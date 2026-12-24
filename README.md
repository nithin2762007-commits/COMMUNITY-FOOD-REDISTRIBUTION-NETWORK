# AnnaSeva Hosur — Community Food Rescue Platform

Live multi-user web app connecting food donors and receivers across **Hosur and nearby areas**, powered by **Supabase** (PostgreSQL + Auth) and ready to deploy on **GitHub + Netlify**.

---

## Features

1. **Home Page** — Welcoming hero with two clear options: **Donor** and **Receiver**.
2. **Simple Login / Register (No OTP)** — Register with Name, Gmail ID, **Phone Number**, Password, User Type (`donor` / `receiver`), and Hosur Area. Log in with just Gmail + Password.
3. **Donor Module** — Post food in **kg** (supports decimals like `1.5 kg`, `5 kg`), Expiry Date/Time (with `+2h`, `+4h`, `+8h`, `Tomorrow` presets), Pickup Address, Hosur Area dropdown, and optional notes. View incoming requests (with receiver phone number) and **Approve / Reject**.
4. **Receiver Module** — Browse active food sorted by **earliest expiry first**, request partial or full **kg** with **server-side atomic quantity locking**, and track status on **My Requests**. Once approved, the donor's phone number and pickup address are revealed.
5. **Automatic Food Handling** — Overdue posts are automatically expired and removed from the receiver feed (with pending locks released). Fully claimed posts (`0 kg` available & locked) disappear automatically.
6. **Local Area Focus** — Hosur Bus Stand, SIPCOT Phase 1 & 2, Bagalur Road, Mathigiri, Avalapalli Road, Thally Road, Moranapalli, Zuzuvadi, and Rayakottai Road.
7. **Admin Panel** — Restricted to `nithin2762007@gmail.com`. View all food posts, filter by status, purge expired posts, and delete inappropriate posts.
8. **Impact Dashboard** — Live stats from Supabase: Total Food Posts, Total Quantity Rescued (`kg`), Successful Requests, Estimated CO2 Avoided (`kg`), Hosur area breakdown, and recent rescues.

---

## Step 1: Set Up Supabase (One Time)

1. Open your Supabase dashboard: [supabase.com](https://supabase.com) → your project.
2. Go to **SQL Editor** → **New Query**.
3. Copy everything from [`supabase_schema.sql`](supabase_schema.sql), paste it, and click **Run**.
4. Go to **Authentication** → **Sign In / Providers** → **Email**:
   - Turn **OFF** **"Confirm email"** and click **Save**.
   - *(This allows Gmail + Password signup/login immediately with no OTP or verification link.)*

---

## Step 2: Run Locally to Test

```powershell
py serve.py
```
Then open `http://localhost:8000` in your browser.

---

## Step 3: Publish to GitHub & Netlify

### Push to GitHub
1. Create a new empty repository on [github.com](https://github.com/new) (e.g., `annaseva-hosur`).
2. Run in this project folder:
   ```powershell
   git remote add origin https://github.com/<YOUR-USERNAME>/annaseva-hosur.git
   git branch -M main
   git push -u origin main
   ```

### Deploy on Netlify (Free)
1. Go to [app.netlify.com](https://app.netlify.com) and sign in with GitHub.
2. Click **Add new site** → **Import an existing project** → **GitHub**.
3. Pick `annaseva-hosur`.
4. Leave Build command blank and Publish directory as `.` (auto-detected from `netlify.toml`).
5. Click **Deploy site**! You'll get a free live `https://....netlify.app` link that auto-updates whenever you push to GitHub.

---

## Admin Login

Register normally on the website using **`nithin2762007@gmail.com`**, your phone number, and your chosen password. Supabase automatically grants **Admin** role to that email and reveals the **Admin Panel** tab in the navbar.
