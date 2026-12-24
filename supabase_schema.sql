-- ==============================================================================
-- AnnaSeva Hosur - Production Supabase Database Schema
-- ==============================================================================
-- HOW TO RUN:
-- 1. Open your Supabase project -> SQL Editor -> New Query
-- 2. Paste this entire file and click "RUN"
-- 3. Also go to Authentication -> Sign In / Providers -> Email:
--    Turn OFF "Confirm email" so users can register with Gmail + Password
--    and log in immediately (no OTP / no verification link).
-- ==============================================================================

-- 1. Helper: Check if current logged-in user is the Admin
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1 FROM auth.users
    WHERE id = auth.uid()
      AND lower(email) = 'nithin2762007@gmail.com'
  );
$$;

-- 2. Profiles Table (linked to Supabase Auth users; stores phone, role, area)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  phone TEXT NOT NULL,
  user_type TEXT NOT NULL CHECK (user_type IN ('donor', 'receiver', 'admin')),
  area TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Automatically create a profile row whenever a new user signs up via Supabase Auth
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role TEXT;
BEGIN
  IF lower(NEW.email) = 'nithin2762007@gmail.com' THEN
    v_role := 'admin';
  ELSE
    v_role := COALESCE(NEW.raw_user_meta_data->>'user_type', 'receiver');
    IF v_role NOT IN ('donor', 'receiver') THEN
      v_role := 'receiver';
    END IF;
  END IF;

  INSERT INTO public.profiles (id, name, email, phone, user_type, area)
  VALUES (
    NEW.id,
    COALESCE(NULLIF(trim(NEW.raw_user_meta_data->>'name'), ''), split_part(NEW.email, '@', 1)),
    lower(NEW.email),
    COALESCE(trim(NEW.raw_user_meta_data->>'phone'), ''),
    v_role,
    COALESCE(NULLIF(trim(NEW.raw_user_meta_data->>'area'), ''), 'Hosur Bus Stand')
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 3. Food Posts Table (quantities in kg, decimal supported e.g. 2.5 kg)
CREATE TABLE IF NOT EXISTS public.food_posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  donor_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  donor_name TEXT NOT NULL,
  donor_phone TEXT NOT NULL,
  food_name TEXT NOT NULL,
  quantity NUMERIC(10, 2) NOT NULL CHECK (quantity > 0),
  available_quantity NUMERIC(10, 2) NOT NULL CHECK (available_quantity >= 0),
  locked_quantity NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (locked_quantity >= 0),
  approved_quantity NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (approved_quantity >= 0),
  expiry_date TIMESTAMPTZ NOT NULL,
  pickup_address TEXT NOT NULL,
  area TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Veg',
  additional_notes TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'fully_claimed', 'expired', 'removed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_food_posts_active_expiry
  ON public.food_posts (status, expiry_date ASC);

-- 4. Food Requests Table (atomic quantity locking + contact details)
CREATE TABLE IF NOT EXISTS public.food_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL REFERENCES public.food_posts(id) ON DELETE CASCADE,
  food_name TEXT NOT NULL,
  donor_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  donor_name TEXT NOT NULL,
  donor_phone TEXT NOT NULL,
  receiver_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  receiver_name TEXT NOT NULL,
  receiver_email TEXT NOT NULL,
  receiver_phone TEXT NOT NULL,
  receiver_area TEXT NOT NULL,
  requested_quantity NUMERIC(10, 2) NOT NULL CHECK (requested_quantity > 0),
  pickup_address TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_food_requests_donor ON public.food_requests (donor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_food_requests_receiver ON public.food_requests (receiver_id, created_at DESC);

-- ==============================================================================
-- 5. ATOMIC RPC FUNCTIONS (Prevents double-booking & enforces ownership)
-- ==============================================================================

-- Expire overdue posts and release any pending locked quantities
CREATE OR REPLACE FUNCTION public.expire_overdue_posts()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INTEGER := 0;
BEGIN
  WITH expired_rows AS (
    UPDATE public.food_posts
    SET status = 'expired', locked_quantity = 0
    WHERE status = 'active' AND expiry_date <= now()
    RETURNING id
  )
  UPDATE public.food_requests
  SET status = 'cancelled',
      notes = COALESCE(NULLIF(notes, '') || ' ', '') || '[Auto-cancelled: Food expired]'
  WHERE status = 'pending'
    AND post_id IN (SELECT id FROM expired_rows);

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

-- Receiver requests partial or full quantity (atomic row lock)
CREATE OR REPLACE FUNCTION public.create_food_request(
  p_post_id UUID,
  p_requested_qty NUMERIC,
  p_notes TEXT DEFAULT ''
)
RETURNS public.food_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_profile public.profiles;
  v_post public.food_posts;
  v_req public.food_requests;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Please log in to request food.';
  END IF;

  IF p_requested_qty IS NULL OR p_requested_qty <= 0 THEN
    RAISE EXCEPTION 'Requested quantity must be greater than 0 kg.';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'User profile not found.';
  END IF;

  -- Clean up overdue posts first
  PERFORM public.expire_overdue_posts();

  -- Lock the specific post row so two receivers cannot grab the same kg
  SELECT * INTO v_post FROM public.food_posts WHERE id = p_post_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Food post not found.';
  END IF;

  IF v_post.status <> 'active' OR v_post.expiry_date <= now() THEN
    RAISE EXCEPTION 'This food post is no longer available or has expired.';
  END IF;

  IF v_post.donor_id = v_user_id THEN
    RAISE EXCEPTION 'You cannot request food from your own post.';
  END IF;

  IF p_requested_qty > v_post.available_quantity THEN
    RAISE EXCEPTION 'Only % kg available right now.', v_post.available_quantity;
  END IF;

  UPDATE public.food_posts
  SET available_quantity = available_quantity - p_requested_qty,
      locked_quantity = locked_quantity + p_requested_qty
  WHERE id = p_post_id;

  INSERT INTO public.food_requests (
    post_id, food_name, donor_id, donor_name, donor_phone,
    receiver_id, receiver_name, receiver_email, receiver_phone, receiver_area,
    requested_quantity, pickup_address, status, notes
  ) VALUES (
    v_post.id, v_post.food_name, v_post.donor_id, v_post.donor_name, v_post.donor_phone,
    v_profile.id, v_profile.name, v_profile.email, v_profile.phone, v_profile.area,
    p_requested_qty, v_post.pickup_address, 'pending', NULLIF(trim(COALESCE(p_notes, '')), '')
  )
  RETURNING * INTO v_req;

  RETURN v_req;
END;
$$;

-- Donor approves a pending request
CREATE OR REPLACE FUNCTION public.approve_food_request(p_request_id UUID)
RETURNS public.food_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_req public.food_requests;
  v_post public.food_posts;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Please log in first.';
  END IF;

  SELECT * INTO v_req FROM public.food_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Request not found.';
  END IF;

  IF v_req.donor_id <> v_user_id AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only the donor can approve this request.';
  END IF;

  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'This request is already %.', v_req.status;
  END IF;

  SELECT * INTO v_post FROM public.food_posts WHERE id = v_req.post_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Associated food post not found.';
  END IF;

  UPDATE public.food_posts
  SET locked_quantity = GREATEST(0, locked_quantity - v_req.requested_quantity),
      approved_quantity = approved_quantity + v_req.requested_quantity,
      status = CASE
        WHEN available_quantity = 0 AND GREATEST(0, locked_quantity - v_req.requested_quantity) = 0
          THEN 'fully_claimed'
        ELSE status
      END
  WHERE id = v_post.id;

  UPDATE public.food_requests
  SET status = 'approved'
  WHERE id = p_request_id
  RETURNING * INTO v_req;

  RETURN v_req;
END;
$$;

-- Donor rejects a pending request (unlocks quantity back to available)
CREATE OR REPLACE FUNCTION public.reject_food_request(p_request_id UUID)
RETURNS public.food_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_req public.food_requests;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Please log in first.';
  END IF;

  SELECT * INTO v_req FROM public.food_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Request not found.';
  END IF;

  IF v_req.donor_id <> v_user_id AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only the donor can reject this request.';
  END IF;

  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'This request is already %.', v_req.status;
  END IF;

  UPDATE public.food_posts
  SET locked_quantity = GREATEST(0, locked_quantity - v_req.requested_quantity),
      available_quantity = available_quantity + v_req.requested_quantity
  WHERE id = v_req.post_id;

  UPDATE public.food_requests
  SET status = 'rejected'
  WHERE id = p_request_id
  RETURNING * INTO v_req;

  RETURN v_req;
END;
$$;

-- Receiver cancels their own pending request (unlocks quantity back to available)
CREATE OR REPLACE FUNCTION public.cancel_food_request(p_request_id UUID)
RETURNS public.food_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_req public.food_requests;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Please log in first.';
  END IF;

  SELECT * INTO v_req FROM public.food_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Request not found.';
  END IF;

  IF v_req.receiver_id <> v_user_id AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only the receiver can cancel this request.';
  END IF;

  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'Only pending requests can be cancelled.';
  END IF;

  UPDATE public.food_posts
  SET locked_quantity = GREATEST(0, locked_quantity - v_req.requested_quantity),
      available_quantity = available_quantity + v_req.requested_quantity
  WHERE id = v_req.post_id;

  UPDATE public.food_requests
  SET status = 'cancelled'
  WHERE id = p_request_id
  RETURNING * INTO v_req;

  RETURN v_req;
END;
$$;

-- Public aggregate stats for the Impact Dashboard (safe to call logged out)
CREATE OR REPLACE FUNCTION public.get_impact_stats()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_total_posts INTEGER;
  v_total_rescued NUMERIC(12, 2);
  v_successful_requests INTEGER;
  v_areas JSONB;
  v_recent JSONB;
BEGIN
  SELECT COUNT(*), COALESCE(SUM(approved_quantity), 0)
  INTO v_total_posts, v_total_rescued
  FROM public.food_posts;

  SELECT COUNT(*) INTO v_successful_requests
  FROM public.food_requests
  WHERE status = 'approved';

  SELECT COALESCE(jsonb_agg(row_to_json(a)), '[]'::jsonb)
  INTO v_areas
  FROM (
    SELECT area, COALESCE(SUM(quantity), 0) AS total_kg
    FROM public.food_posts
    GROUP BY area
    ORDER BY total_kg DESC
    LIMIT 6
  ) a;

  SELECT COALESCE(jsonb_agg(row_to_json(r)), '[]'::jsonb)
  INTO v_recent
  FROM (
    SELECT food_name, receiver_name, receiver_area, requested_quantity, created_at
    FROM public.food_requests
    WHERE status = 'approved'
    ORDER BY created_at DESC
    LIMIT 5
  ) r;

  RETURN jsonb_build_object(
    'total_posts', v_total_posts,
    'total_rescued_kg', v_total_rescued,
    'successful_requests', v_successful_requests,
    'areas', v_areas,
    'recent', v_recent
  );
END;
$$;

-- ==============================================================================
-- 6. ROW LEVEL SECURITY (RLS) POLICIES
-- ==============================================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.food_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.food_requests ENABLE ROW LEVEL SECURITY;

-- Profiles: users read/update only their own profile; admin reads all
DROP POLICY IF EXISTS "profiles_select_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_select_own_or_admin" ON public.profiles
  FOR SELECT USING (auth.uid() = id OR public.is_admin());

DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own" ON public.profiles
  FOR UPDATE USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- Food Posts:
-- Anyone can browse active non-expired posts; donors see their own; admin sees all
DROP POLICY IF EXISTS "food_posts_select" ON public.food_posts;
CREATE POLICY "food_posts_select" ON public.food_posts
  FOR SELECT USING (
    (status = 'active' AND expiry_date > now() AND available_quantity > 0)
    OR donor_id = auth.uid()
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "food_posts_insert_donor" ON public.food_posts;
CREATE POLICY "food_posts_insert_donor" ON public.food_posts
  FOR INSERT WITH CHECK (auth.uid() = donor_id);

DROP POLICY IF EXISTS "food_posts_update_owner_or_admin" ON public.food_posts;
CREATE POLICY "food_posts_update_owner_or_admin" ON public.food_posts
  FOR UPDATE USING (donor_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "food_posts_delete_owner_or_admin" ON public.food_posts;
CREATE POLICY "food_posts_delete_owner_or_admin" ON public.food_posts
  FOR DELETE USING (donor_id = auth.uid() OR public.is_admin());

-- Food Requests:
-- Only involved donor, receiver, or admin can view a request
DROP POLICY IF EXISTS "food_requests_select" ON public.food_requests;
CREATE POLICY "food_requests_select" ON public.food_requests
  FOR SELECT USING (
    donor_id = auth.uid()
    OR receiver_id = auth.uid()
    OR public.is_admin()
  );

-- Direct inserts/updates blocked from client; use the atomic RPC functions above.
-- (Admins can still delete if needed.)
DROP POLICY IF EXISTS "food_requests_delete_admin" ON public.food_requests;
CREATE POLICY "food_requests_delete_admin" ON public.food_requests
  FOR DELETE USING (public.is_admin());

-- Grant execute permissions on RPCs to browser roles
GRANT EXECUTE ON FUNCTION public.expire_overdue_posts() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_impact_stats() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_food_request(UUID, NUMERIC, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.approve_food_request(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reject_food_request(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_food_request(UUID) TO authenticated;
