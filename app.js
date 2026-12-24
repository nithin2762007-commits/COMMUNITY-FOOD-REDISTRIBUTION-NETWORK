/**
 * AnnaSeva Hosur - Live Production Web App
 * Connected to Supabase PostgreSQL + Supabase Auth (Email/Password, No OTP)
 */

// ==============================================================================
// 1. SUPABASE CONFIGURATION & CONSTANTS
// ==============================================================================

const SUPABASE_URL = "https://jikepseusxrxcgjivqsq.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_K9CUprAfBnuPlfoupGQiFw_v94lJD2s";
const ADMIN_EMAIL = "nithin2762007@gmail.com";

const HOSUR_AREAS = [
  "Hosur Bus Stand",
  "SIPCOT Phase 1",
  "SIPCOT Phase 2",
  "Bagalur Road",
  "Mathigiri",
  "Avalapalli Road",
  "Thally Road",
  "Moranapalli",
  "Zuzuvadi",
  "Rayakottai Road"
];

let sb = null;
let currentSession = null;
let currentProfile = null;
let currentView = "home";
let donorActiveTab = "requests";
let receiverActiveTab = "browse";
let adminTableFilter = "all";
let cachedBrowsePosts = [];

function initSupabase() {
  if (!window.supabase) {
    setDbStatus("SDK Missing", false);
    showToast("Supabase SDK failed to load. Please check your internet connection.", "error");
    return false;
  }
  sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
  return true;
}

function setDbStatus(text, ok = true) {
  const badge = document.getElementById("dbStatusBadge");
  const dot = document.getElementById("dbStatusDot");
  if (badge) badge.textContent = text;
  if (dot) {
    dot.className = `w-2 h-2 rounded-full ${ok ? "bg-emerald-400" : "bg-rose-400"}`;
  }
}

function isAdminUser() {
  return Boolean(
    currentProfile &&
    (currentProfile.user_type === "admin" ||
      (currentProfile.email || "").toLowerCase() === ADMIN_EMAIL)
  );
}

function formatKg(val) {
  const n = Number(val || 0);
  if (Number.isInteger(n)) return `${n} kg`;
  return `${Number(n.toFixed(2))} kg`;
}

// ==============================================================================
// 2. AUTHENTICATION & SESSION (Simple Gmail + Password, No OTP)
// ==============================================================================

async function loadUserProfile(user) {
  if (!user) {
    currentProfile = null;
    updateNavbarSessionUi();
    return null;
  }

  const { data, error } = await sb
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();

  if (error) {
    console.error("Profile fetch error:", error);
  }

  if (data) {
    currentProfile = data;
  } else {
    // Fallback from auth metadata if trigger hasn't settled yet
    const meta = user.user_metadata || {};
    currentProfile = {
      id: user.id,
      email: (user.email || "").toLowerCase(),
      name: meta.name || (user.email || "User").split("@")[0],
      phone: meta.phone || "",
      user_type: (user.email || "").toLowerCase() === ADMIN_EMAIL ? "admin" : (meta.user_type || "receiver"),
      area: meta.area || "Hosur Bus Stand"
    };
  }

  updateNavbarSessionUi();
  return currentProfile;
}

function updateNavbarSessionUi() {
  const authBtn = document.getElementById("authModalBtn");
  const userProfileNav = document.getElementById("userProfileNav");
  const navUserName = document.getElementById("navUserName");
  const navUserRole = document.getElementById("navUserRole");
  const navUserAvatar = document.getElementById("navUserAvatar");
  const navAdmin = document.getElementById("nav-admin");
  const mobileNavAdmin = document.getElementById("mobile-nav-admin");

  if (currentProfile) {
    authBtn.classList.add("hidden");
    userProfileNav.classList.remove("hidden");
    userProfileNav.classList.add("flex");
    navUserName.textContent = currentProfile.name;
    navUserRole.textContent = `${currentProfile.user_type} • ${currentProfile.area}`;
    navUserAvatar.textContent = (currentProfile.name || "U").charAt(0).toUpperCase();
  } else {
    authBtn.classList.remove("hidden");
    userProfileNav.classList.add("hidden");
    userProfileNav.classList.remove("flex");
  }

  const showAdmin = isAdminUser();
  if (navAdmin) navAdmin.classList.toggle("hidden", !showAdmin);
  if (mobileNavAdmin) mobileNavAdmin.classList.toggle("hidden", !showAdmin);
}

function openAuthModal(tab = "login") {
  document.getElementById("authModal").classList.remove("hidden");
  switchAuthTab(tab);
  lucide.createIcons();
}

function closeAuthModal() {
  document.getElementById("authModal").classList.add("hidden");
}

function switchAuthTab(tab) {
  const loginTab = document.getElementById("authTabLogin");
  const regTab = document.getElementById("authTabRegister");
  const loginForm = document.getElementById("loginForm");
  const regForm = document.getElementById("registerForm");

  if (tab === "login") {
    loginTab.classList.add("text-emerald-700", "border-emerald-600", "font-bold");
    loginTab.classList.remove("text-slate-400", "border-transparent");
    regTab.classList.remove("text-emerald-700", "border-emerald-600", "font-bold");
    regTab.classList.add("text-slate-400", "border-transparent");
    loginForm.classList.remove("hidden");
    regForm.classList.add("hidden");
  } else {
    regTab.classList.add("text-emerald-700", "border-emerald-600", "font-bold");
    regTab.classList.remove("text-slate-400", "border-transparent");
    loginTab.classList.remove("text-emerald-700", "border-emerald-600", "font-bold");
    loginTab.classList.add("text-slate-400", "border-transparent");
    regForm.classList.remove("hidden");
    loginForm.classList.add("hidden");
  }
}

async function handleLoginSubmit(e) {
  e.preventDefault();
  const btn = document.getElementById("loginSubmitBtn");
  const email = document.getElementById("loginEmail").value.trim().toLowerCase();
  const password = document.getElementById("loginPassword").value;

  setButtonLoading(btn, true, "Signing in...");
  try {
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) {
      if ((error.message || "").toLowerCase().includes("email not confirmed")) {
        showToast("Turn off 'Confirm email' in Supabase Auth settings so users can sign in directly.", "error");
      } else {
        showToast(error.message || "Invalid email or password.", "error");
      }
      return;
    }

    currentSession = data.session;
    await loadUserProfile(data.user);
    closeAuthModal();
    document.getElementById("loginForm").reset();
    showToast(`Welcome back, ${currentProfile.name}!`, "success");

    if (isAdminUser()) navigateView("admin");
    else if (currentProfile.user_type === "donor") navigateView("donor");
    else navigateView("receiver");
  } finally {
    setButtonLoading(btn, false, "Sign In");
  }
}

async function handleRegisterSubmit(e) {
  e.preventDefault();
  const btn = document.getElementById("registerSubmitBtn");
  const name = document.getElementById("regName").value.trim();
  const email = document.getElementById("regEmail").value.trim().toLowerCase();
  const phone = document.getElementById("regPhone").value.trim();
  const password = document.getElementById("regPassword").value;
  const user_type = email === ADMIN_EMAIL ? "admin" : document.getElementById("regUserType").value;
  const area = document.getElementById("regArea").value;

  setButtonLoading(btn, true, "Creating account...");
  try {
    const { data, error } = await sb.auth.signUp({
      email,
      password,
      options: {
        data: { name, phone, user_type, area }
      }
    });

    if (error) {
      showToast(error.message || "Could not register account.", "error");
      return;
    }

    if (!data.session) {
      showToast("Account created! Please disable 'Confirm email' in Supabase Authentication settings so new users can log in immediately without email confirmation.", "info");
      switchAuthTab("login");
      return;
    }

    currentSession = data.session;
    await loadUserProfile(data.user);
    closeAuthModal();
    document.getElementById("registerForm").reset();
    showToast(`Registration complete! Welcome to AnnaSeva Hosur, ${name}.`, "success");

    if (isAdminUser()) navigateView("admin");
    else if (currentProfile.user_type === "donor") navigateView("donor");
    else navigateView("receiver");
  } finally {
    setButtonLoading(btn, false, "Register & Get Started");
  }
}

async function logoutUser() {
  await sb.auth.signOut();
  currentSession = null;
  currentProfile = null;
  updateNavbarSessionUi();
  showToast("You have been signed out.", "info");
  navigateView("home");
}

// ==============================================================================
// 3. AUTOMATIC EXPIRY HANDLING
// ==============================================================================

async function triggerExpiryCleanup() {
  if (!sb) return;
  try {
    await sb.rpc("expire_overdue_posts");
  } catch (e) {
    // Non-fatal; SELECT policies also filter expiry_date > now()
    console.warn("Expiry cleanup skipped:", e);
  }
}

// Run cleanup every 30 seconds while app is open
setInterval(() => {
  triggerExpiryCleanup().then(() => {
    if (currentView !== "home") renderCurrentView();
  });
}, 30000);

// ==============================================================================
// 4. VIEW NAVIGATION & ROUTING
// ==============================================================================

function navigateView(viewName) {
  if (viewName === "admin" && !isAdminUser()) {
    showToast("Admin Panel is restricted to the administrator account.", "error");
    return;
  }

  currentView = viewName;

  document.querySelectorAll(".view-panel").forEach(panel => {
    panel.classList.add("hidden");
    panel.classList.remove("block");
  });

  const target = document.getElementById(`view-${viewName}`);
  if (target) {
    target.classList.remove("hidden");
    target.classList.add("block");
  }

  ["home", "receiver", "donor", "impact", "admin"].forEach(name => {
    const navBtn = document.getElementById(`nav-${name}`);
    if (navBtn) {
      if (name === viewName) {
        navBtn.classList.add("text-emerald-700", "bg-emerald-50", "font-bold");
        navBtn.classList.remove("text-slate-600");
      } else {
        navBtn.classList.remove("text-emerald-700", "bg-emerald-50", "font-bold");
        navBtn.classList.add("text-slate-600");
      }
    }
  });

  window.scrollTo({ top: 0, behavior: "smooth" });
  renderCurrentView();
  lucide.createIcons();
}

function renderCurrentView() {
  if (currentView === "receiver") {
    if (receiverActiveTab === "browse") renderReceiverFoodList();
    renderMyRequestsList();
  } else if (currentView === "donor") {
    renderDonorPortal();
  } else if (currentView === "impact") {
    renderImpactDashboard();
  } else if (currentView === "admin") {
    renderAdminPanel();
  }
}

function selectUserRoleChoice(role) {
  if (!currentProfile) {
    openAuthModal("register");
    const regUserType = document.getElementById("regUserType");
    if (regUserType) regUserType.value = role;
    return;
  }
  navigateView(role === "donor" ? "donor" : "receiver");
}

// ==============================================================================
// 5. DONOR MODULE
// ==============================================================================

function switchDonorTab(tab) {
  donorActiveTab = tab;
  const tabReq = document.getElementById("tab-donor-requests");
  const tabPosts = document.getElementById("tab-donor-posts");
  const contentReq = document.getElementById("donorTabRequests");
  const contentPosts = document.getElementById("donorTabPosts");

  if (tab === "requests") {
    tabReq.className = "pb-3 text-sm font-bold text-emerald-700 border-b-2 border-emerald-600 flex items-center gap-2";
    tabPosts.className = "pb-3 text-sm font-semibold text-slate-500 hover:text-slate-800 border-b-2 border-transparent flex items-center gap-2";
    contentReq.classList.remove("hidden");
    contentPosts.classList.add("hidden");
  } else {
    tabPosts.className = "pb-3 text-sm font-bold text-emerald-700 border-b-2 border-emerald-600 flex items-center gap-2";
    tabReq.className = "pb-3 text-sm font-semibold text-slate-500 hover:text-slate-800 border-b-2 border-transparent flex items-center gap-2";
    contentPosts.classList.remove("hidden");
    contentReq.classList.add("hidden");
  }
  renderDonorPortal();
}

function openPostFoodModal() {
  if (!currentProfile) {
    openAuthModal("login");
    showToast("Please log in to post surplus food.", "info");
    return;
  }
  document.getElementById("postFoodModal").classList.remove("hidden");
  setExpiryPreset(3);
  if (currentProfile.area) {
    document.getElementById("postArea").value = currentProfile.area;
  }
  lucide.createIcons();
}

function closePostFoodModal() {
  document.getElementById("postFoodModal").classList.add("hidden");
}

function setExpiryPreset(hours) {
  const d = new Date();
  d.setMinutes(d.getMinutes() + Math.round(hours * 60));
  const pad = n => String(n).padStart(2, "0");
  const str = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const input = document.getElementById("postExpiryDate");
  if (input) input.value = str;
}

async function handleFoodPostSubmit(e) {
  e.preventDefault();
  if (!currentProfile) return;

  const btn = document.getElementById("postFoodSubmitBtn");
  const food_name = document.getElementById("postFoodName").value.trim();
  const quantity = parseFloat(document.getElementById("postQuantity").value);
  const category = document.getElementById("postFoodCategory").value;
  const expiryInput = document.getElementById("postExpiryDate").value;
  const expiry_date = new Date(expiryInput).toISOString();
  const area = document.getElementById("postArea").value;
  const pickup_address = document.getElementById("postPickupAddress").value.trim();
  const additional_notes = document.getElementById("postAdditionalNotes").value.trim();

  if (isNaN(quantity) || quantity <= 0) {
    showToast("Please enter a valid weight in kg.", "error");
    return;
  }
  if (new Date(expiry_date) <= new Date()) {
    showToast("Expiry date and time must be in the future.", "error");
    return;
  }

  setButtonLoading(btn, true, "Publishing...");
  try {
    const { error } = await sb.from("food_posts").insert([{
      donor_id: currentProfile.id,
      donor_name: currentProfile.name,
      donor_phone: currentProfile.phone || "",
      food_name,
      quantity,
      available_quantity: quantity,
      locked_quantity: 0,
      approved_quantity: 0,
      expiry_date,
      pickup_address,
      area,
      category,
      additional_notes: additional_notes || null,
      status: "active"
    }]);

    if (error) {
      showToast(error.message || "Failed to publish food post.", "error");
      return;
    }

    closePostFoodModal();
    document.getElementById("foodPostForm").reset();
    showToast(`Published "${food_name}" (${formatKg(quantity)})!`, "success");
    switchDonorTab("posts");
  } finally {
    setButtonLoading(btn, false, "Publish Food Donation");
  }
}

async function renderDonorPortal() {
  const reqContainer = document.getElementById("incomingRequestsList");
  const postsContainer = document.getElementById("myFoodPostsList");

  if (!currentProfile) {
    document.getElementById("incomingRequestsCountBadge").textContent = "0";
    document.getElementById("myPostsCountBadge").textContent = "0";
    const promptHtml = `
      <div class="col-span-full bg-white rounded-xl p-10 border border-slate-200 text-center">
        <p class="text-base font-bold text-slate-800">Please log in to manage donations</p>
        <p class="text-xs text-slate-500 mt-1 mb-4">Sign in with your Gmail and password to post food and approve incoming requests.</p>
        <button onclick="openAuthModal('login')" class="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg">Login / Register</button>
      </div>`;
    reqContainer.innerHTML = promptHtml;
    postsContainer.innerHTML = promptHtml;
    return;
  }

  await triggerExpiryCleanup();

  const [postsRes, reqsRes] = await Promise.all([
    sb.from("food_posts").select("*").eq("donor_id", currentProfile.id).order("created_at", { ascending: false }),
    sb.from("food_requests").select("*").eq("donor_id", currentProfile.id).order("created_at", { ascending: false })
  ]);

  if (postsRes.error) showToast("Error loading your listings: " + postsRes.error.message, "error");
  if (reqsRes.error) showToast("Error loading requests: " + reqsRes.error.message, "error");

  const myPosts = postsRes.data || [];
  const incomingReqs = reqsRes.data || [];

  const pendingCount = incomingReqs.filter(r => r.status === "pending").length;
  document.getElementById("incomingRequestsCountBadge").textContent = pendingCount;
  document.getElementById("myPostsCountBadge").textContent = myPosts.filter(p => p.status === "active").length;

  // Render Incoming Requests
  if (incomingReqs.length === 0) {
    reqContainer.innerHTML = `
      <div class="bg-white rounded-xl p-8 border border-slate-200 text-center">
        <div class="w-12 h-12 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-3">
          <i data-lucide="inbox" class="w-6 h-6"></i>
        </div>
        <p class="text-sm font-semibold text-slate-700">No incoming requests yet</p>
        <p class="text-xs text-slate-400 mt-1">When receivers in Hosur request your food, they will appear here with their phone number for pickup.</p>
      </div>`;
  } else {
    reqContainer.innerHTML = incomingReqs.map(req => {
      const isPending = req.status === "pending";
      let statusBadge = "";
      if (req.status === "approved") {
        statusBadge = `<span class="px-2.5 py-1 text-xs font-bold rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300">Approved</span>`;
      } else if (req.status === "rejected") {
        statusBadge = `<span class="px-2.5 py-1 text-xs font-semibold rounded-full bg-rose-100 text-rose-800">Rejected</span>`;
      } else if (req.status === "cancelled") {
        statusBadge = `<span class="px-2.5 py-1 text-xs font-semibold rounded-full bg-slate-100 text-slate-600">Cancelled / Expired</span>`;
      } else {
        statusBadge = `<span class="px-2.5 py-1 text-xs font-bold rounded-full bg-amber-100 text-amber-800 border border-amber-300">Pending Approval</span>`;
      }

      const phoneHtml = req.receiver_phone
        ? `<a href="tel:${escapeHtml(req.receiver_phone)}" class="inline-flex items-center gap-1 text-emerald-700 font-bold hover:underline"><i data-lucide="phone" class="w-3.5 h-3.5"></i> ${escapeHtml(req.receiver_phone)}</a>`
        : `<span class="text-slate-400">No phone</span>`;

      return `
        <div class="bg-white p-5 rounded-xl border border-slate-200/90 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div class="space-y-1.5">
            <div class="flex flex-wrap items-center gap-2">
              <span class="font-bold text-slate-900 text-base">${escapeHtml(req.food_name)}</span>
              ${statusBadge}
            </div>
            <div class="text-xs text-slate-600 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span><strong>Receiver:</strong> ${escapeHtml(req.receiver_name)}</span>
              <span>&bull;</span>
              <span>${phoneHtml}</span>
              <span>&bull;</span>
              <span><strong>Area:</strong> ${escapeHtml(req.receiver_area)}</span>
              <span>&bull;</span>
              <span class="font-semibold text-emerald-700"><strong>Requested:</strong> ${formatKg(req.requested_quantity)}</span>
            </div>
            ${req.notes ? `<p class="text-xs text-slate-500 italic bg-slate-50 p-2 rounded-lg mt-1">"${escapeHtml(req.notes)}"</p>` : ""}
            <p class="text-[11px] text-slate-400">Requested at: ${new Date(req.created_at).toLocaleString()}</p>
          </div>

          ${isPending ? `
            <div class="flex items-center gap-2 shrink-0">
              <button onclick="approveRequest('${req.id}')" class="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-xs shadow-sm transition flex items-center gap-1.5">
                <i data-lucide="check" class="w-4 h-4"></i> Approve
              </button>
              <button onclick="rejectRequest('${req.id}')" class="px-3 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-300 font-semibold rounded-lg text-xs transition flex items-center gap-1.5">
                <i data-lucide="x" class="w-4 h-4"></i> Reject
              </button>
            </div>
          ` : ""}
        </div>`;
    }).join("");
  }

  // Render My Listings
  if (myPosts.length === 0) {
    postsContainer.innerHTML = `
      <div class="col-span-full bg-white rounded-xl p-8 border border-slate-200 text-center">
        <p class="text-sm font-semibold text-slate-700">No food posts created yet</p>
        <p class="text-xs text-slate-400 mt-1">Click "Post New Food" to list surplus food in kg.</p>
      </div>`;
  } else {
    postsContainer.innerHTML = myPosts.map(post => {
      const expDate = new Date(post.expiry_date);
      const total = Number(post.quantity || 1);
      const avail = Number(post.available_quantity || 0);
      const locked = Number(post.locked_quantity || 0);
      const approved = Number(post.approved_quantity || 0);

      const availPct = Math.round((avail / total) * 100);
      const lockedPct = Math.round((locked / total) * 100);
      const approvedPct = Math.round((approved / total) * 100);

      return `
        <div class="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-3">
          <div class="flex justify-between items-start gap-2">
            <div>
              <span class="text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">${escapeHtml(post.category || "Food")}</span>
              <h4 class="font-bold text-slate-900 text-base mt-1">${escapeHtml(post.food_name)}</h4>
            </div>
            <span class="text-[11px] font-bold px-2 py-0.5 rounded-full ${post.status === 'active' ? 'bg-emerald-100 text-emerald-800' : post.status === 'expired' ? 'bg-rose-100 text-rose-800' : 'bg-slate-100 text-slate-700'}">
              ${escapeHtml(post.status).toUpperCase().replace("_", " ")}
            </span>
          </div>

          <div class="space-y-1">
            <div class="flex flex-wrap justify-between gap-1 text-[11px] text-slate-600 font-medium">
              <span>Avail: <strong class="text-emerald-700">${formatKg(avail)}</strong></span>
              <span>Lock: <strong class="text-amber-600">${formatKg(locked)}</strong></span>
              <span>Appr: <strong class="text-slate-700">${formatKg(approved)}</strong></span>
              <span>Total: ${formatKg(total)}</span>
            </div>
            <div class="quantity-bar-container">
              <div class="quantity-bar-available" style="width: ${availPct}%"></div>
              <div class="quantity-bar-locked" style="width: ${lockedPct}%"></div>
              <div class="quantity-bar-claimed" style="width: ${approvedPct}%"></div>
            </div>
          </div>

          <div class="text-xs text-slate-500 space-y-1 border-t border-slate-100 pt-2">
            <p><i data-lucide="map-pin" class="w-3.5 h-3.5 inline mr-1 text-slate-400"></i> ${escapeHtml(post.area)} &bull; ${escapeHtml(post.pickup_address)}</p>
            <p><i data-lucide="clock" class="w-3.5 h-3.5 inline mr-1 text-slate-400"></i> Expiry: ${expDate.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} (${expDate.toLocaleDateString()})</p>
          </div>
        </div>`;
    }).join("");
  }

  lucide.createIcons();
}

async function approveRequest(requestId) {
  const { data, error } = await sb.rpc("approve_food_request", { p_request_id: requestId });
  if (error) {
    showToast(error.message || "Could not approve request.", "error");
    return;
  }
  showToast(`Approved ${formatKg(data.requested_quantity)}! Your phone number is now shared with the receiver.`, "success");
  renderDonorPortal();
}

async function rejectRequest(requestId) {
  const { data, error } = await sb.rpc("reject_food_request", { p_request_id: requestId });
  if (error) {
    showToast(error.message || "Could not reject request.", "error");
    return;
  }
  showToast(`Request rejected. ${formatKg(data.requested_quantity)} returned to available pool.`, "info");
  renderDonorPortal();
}

// ==============================================================================
// 6. RECEIVER MODULE
// ==============================================================================

function switchReceiverTab(tab) {
  receiverActiveTab = tab;
  const tabBrowse = document.getElementById("tab-rec-browse");
  const tabMyReq = document.getElementById("tab-rec-myrequests");
  const viewBrowse = document.getElementById("receiverBrowseView");
  const viewFilters = document.getElementById("receiverBrowseFilters");
  const viewMyReq = document.getElementById("receiverMyRequestsView");

  if (tab === "browse") {
    tabBrowse.className = "px-3 py-1.5 rounded-lg text-sm font-semibold bg-emerald-100 text-emerald-800 border border-emerald-300";
    tabMyReq.className = "px-3 py-1.5 rounded-lg text-sm font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200";
    viewBrowse.classList.remove("hidden");
    viewFilters.classList.remove("hidden");
    viewMyReq.classList.add("hidden");
    renderReceiverFoodList();
  } else {
    tabMyReq.className = "px-3 py-1.5 rounded-lg text-sm font-semibold bg-emerald-100 text-emerald-800 border border-emerald-300";
    tabBrowse.className = "px-3 py-1.5 rounded-lg text-sm font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200";
    viewBrowse.classList.add("hidden");
    viewFilters.classList.add("hidden");
    viewMyReq.classList.remove("hidden");
    renderMyRequestsList();
  }
}

async function renderReceiverFoodList() {
  const grid = document.getElementById("availableFoodGrid");
  if (!grid) return;

  await triggerExpiryCleanup();

  const { data, error } = await sb
    .from("food_posts")
    .select("*")
    .eq("status", "active")
    .gt("available_quantity", 0)
    .gt("expiry_date", new Date().toISOString())
    .order("expiry_date", { ascending: true });

  if (error) {
    showToast("Error loading food listings: " + error.message, "error");
    return;
  }

  cachedBrowsePosts = data || [];
  const searchTerm = (document.getElementById("foodSearchInput")?.value || "").toLowerCase().trim();
  const areaFilter = document.getElementById("foodAreaFilter")?.value || "ALL";
  const now = new Date();

  const activePosts = cachedBrowsePosts.filter(post => {
    if (areaFilter !== "ALL" && post.area !== areaFilter) return false;
    if (searchTerm &&
      !post.food_name.toLowerCase().includes(searchTerm) &&
      !post.donor_name.toLowerCase().includes(searchTerm)) {
      return false;
    }
    return true;
  });

  if (activePosts.length === 0) {
    grid.innerHTML = `
      <div class="col-span-full bg-white rounded-xl p-10 border border-slate-200 text-center">
        <div class="w-12 h-12 rounded-full bg-amber-50 text-amber-500 flex items-center justify-center mx-auto mb-3">
          <i data-lucide="utensils" class="w-6 h-6"></i>
        </div>
        <h4 class="text-base font-bold text-slate-800">No Food Available Right Now</h4>
        <p class="text-xs text-slate-500 mt-1 max-w-md mx-auto">
          All surplus food in this area has been claimed or expired. Check back soon or select "All Hosur Areas".
        </p>
      </div>`;
    lucide.createIcons();
    return;
  }

  grid.innerHTML = activePosts.map(post => {
    const expDate = new Date(post.expiry_date);
    const diffMinutes = Math.max(0, Math.floor((expDate - now) / 60000));
    const hours = Math.floor(diffMinutes / 60);
    const mins = diffMinutes % 60;

    let countdownText = `Expires in ${hours}h ${mins}m`;
    let badgeClass = "badge-fresh";
    let urgencyIcon = "clock";

    if (hours === 0 && mins <= 90) {
      countdownText = `Expiring in ${mins}m!`;
      badgeClass = "badge-urgent font-bold";
      urgencyIcon = "alert-triangle";
    } else if (hours < 4) {
      badgeClass = "badge-warning font-semibold";
      urgencyIcon = "clock-3";
    }

    const lockedQty = Number(post.locked_quantity || 0);
    const isOwnPost = currentProfile && currentProfile.id === post.donor_id;

    return `
      <div class="card-hover bg-white rounded-2xl border border-slate-200/90 shadow-sm p-5 flex flex-col justify-between space-y-4">
        <div>
          <div class="flex items-center justify-between gap-2 mb-2">
            <span class="text-[11px] font-bold px-2 py-0.5 rounded-full ${post.category === 'Veg' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-700 border border-amber-200'}">
              ${post.category === 'Veg' ? '🟢 Pure Veg' : escapeHtml(post.category || 'Cooked Food')}
            </span>
            <span class="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-full ${badgeClass}">
              <i data-lucide="${urgencyIcon}" class="w-3.5 h-3.5"></i> ${countdownText}
            </span>
          </div>

          <h3 class="font-extrabold text-slate-900 text-lg leading-snug">${escapeHtml(post.food_name)}</h3>
          <p class="text-xs text-slate-500 font-medium mt-0.5">By ${escapeHtml(post.donor_name)}</p>

          <div class="mt-3.5 bg-slate-50 p-3 rounded-xl border border-slate-100 text-xs">
            <div class="flex justify-between items-center mb-1">
              <span class="text-slate-600 font-medium">Available to Request:</span>
              <span class="text-base font-black text-emerald-700">${formatKg(post.available_quantity)}</span>
            </div>
            ${lockedQty > 0 ? `
              <div class="flex items-center gap-1 text-[11px] text-amber-700 font-medium mt-1">
                <i data-lucide="lock" class="w-3 h-3 text-amber-600"></i>
                <span>${formatKg(lockedQty)} currently locked pending approval</span>
              </div>` : ""}
          </div>

          <div class="mt-3 space-y-1 text-xs text-slate-600">
            <div class="flex items-start gap-1.5">
              <i data-lucide="map-pin" class="w-4 h-4 text-emerald-600 shrink-0 mt-0.5"></i>
              <span><strong>${escapeHtml(post.area)}:</strong> ${escapeHtml(post.pickup_address)}</span>
            </div>
            ${post.additional_notes ? `
              <div class="flex items-start gap-1.5 text-slate-500 italic mt-1">
                <i data-lucide="info" class="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5"></i>
                <span>${escapeHtml(post.additional_notes)}</span>
              </div>` : ""}
          </div>
        </div>

        ${isOwnPost
          ? `<div class="w-full py-2.5 bg-slate-100 text-slate-500 font-semibold rounded-xl text-xs text-center">Your own donation post</div>`
          : `<button onclick="openRequestFoodModal('${post.id}')" class="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs shadow-md shadow-emerald-600/20 transition flex items-center justify-center gap-1.5">
              <i data-lucide="hand" class="w-4 h-4"></i> Request Food (Lock kg)
            </button>`}
      </div>`;
  }).join("");

  lucide.createIcons();
}

function openRequestFoodModal(postId) {
  if (!currentProfile) {
    openAuthModal("login");
    showToast("Please log in to request food.", "info");
    return;
  }

  const post = cachedBrowsePosts.find(p => p.id === postId);
  if (!post) return;

  document.getElementById("reqPostId").value = post.id;
  document.getElementById("reqModalFoodTitle").textContent = `Request: ${post.food_name}`;
  document.getElementById("reqModalDonorDetails").textContent = `Offered by ${post.donor_name} (${post.area})`;

  const avail = Number(post.available_quantity);
  const qtyInput = document.getElementById("reqQtyInput");
  qtyInput.max = avail;
  qtyInput.value = Math.min(2, avail);

  document.getElementById("reqMaxAvailableText").textContent = `Max Available: ${formatKg(avail)}`;
  document.getElementById("requestFoodModal").classList.remove("hidden");
  lucide.createIcons();
}

function closeRequestFoodModal() {
  document.getElementById("requestFoodModal").classList.add("hidden");
}

async function handleFoodRequestSubmit(e) {
  e.preventDefault();
  if (!currentProfile) return;

  const btn = document.getElementById("requestFoodSubmitBtn");
  const postId = document.getElementById("reqPostId").value;
  const qty = parseFloat(document.getElementById("reqQtyInput").value);
  const notes = document.getElementById("reqNotes").value.trim();

  if (isNaN(qty) || qty <= 0) {
    showToast("Please enter a valid quantity in kg.", "error");
    return;
  }

  setButtonLoading(btn, true, "Locking quantity...");
  try {
    const { data, error } = await sb.rpc("create_food_request", {
      p_post_id: postId,
      p_requested_qty: qty,
      p_notes: notes
    });

    if (error) {
      showToast(error.message || "Could not lock quantity.", "error");
      return;
    }

    closeRequestFoodModal();
    document.getElementById("foodRequestForm").reset();
    showToast(`Locked ${formatKg(data.requested_quantity)}! Waiting for donor approval.`, "success");
    switchReceiverTab("myrequests");
  } finally {
    setButtonLoading(btn, false, "Confirm & Lock Quantity");
  }
}

async function renderMyRequestsList() {
  const container = document.getElementById("myRequestsList");
  if (!currentProfile) {
    document.getElementById("myRequestsCountBadge").textContent = "0";
    container.innerHTML = `
      <div class="bg-white rounded-xl p-8 border border-slate-200 text-center">
        <p class="text-sm font-semibold text-slate-700">Please log in to view your requests</p>
        <button onclick="openAuthModal('login')" class="mt-3 px-4 py-2 bg-emerald-600 text-white text-xs font-bold rounded-lg">Login / Register</button>
      </div>`;
    return;
  }

  const { data, error } = await sb
    .from("food_requests")
    .select("*")
    .eq("receiver_id", currentProfile.id)
    .order("created_at", { ascending: false });

  if (error) {
    showToast("Error loading your requests: " + error.message, "error");
    return;
  }

  const myRequests = data || [];
  document.getElementById("myRequestsCountBadge").textContent = myRequests.length;

  if (myRequests.length === 0) {
    container.innerHTML = `
      <div class="bg-white rounded-xl p-8 border border-slate-200 text-center">
        <p class="text-sm font-semibold text-slate-700">No requests made yet</p>
        <p class="text-xs text-slate-400 mt-1">Browse available food in Hosur and submit your first request.</p>
      </div>`;
    return;
  }

  container.innerHTML = myRequests.map(req => {
    let statusCallout = "";
    if (req.status === "approved") {
      const donorPhoneHtml = req.donor_phone
        ? `<a href="tel:${escapeHtml(req.donor_phone)}" class="inline-flex items-center gap-1 font-bold text-emerald-800 underline"><i data-lucide="phone" class="w-3.5 h-3.5"></i> ${escapeHtml(req.donor_phone)}</a>`
        : "Not provided";
      statusCallout = `
        <div class="bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-xs text-emerald-900 mt-3 flex items-start gap-2">
          <i data-lucide="check-circle" class="w-4 h-4 text-emerald-600 shrink-0 mt-0.5"></i>
          <div class="space-y-1">
            <div><strong>Approved for Pickup!</strong> Donor: ${escapeHtml(req.donor_name)}</div>
            <div><strong>Donor Phone:</strong> ${donorPhoneHtml}</div>
            <div><strong>Pickup Address:</strong> ${escapeHtml(req.pickup_address)}</div>
          </div>
        </div>`;
    } else if (req.status === "pending") {
      statusCallout = `
        <div class="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900 mt-3 flex items-start gap-2">
          <i data-lucide="lock" class="w-4 h-4 text-amber-600 shrink-0 mt-0.5"></i>
          <div>
            <strong>Quantity Locked:</strong> ${formatKg(req.requested_quantity)} reserved for you. Waiting for ${escapeHtml(req.donor_name)} to approve. Donor phone will appear once approved.
          </div>
        </div>`;
    } else if (req.status === "rejected") {
      statusCallout = `
        <div class="bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs text-rose-900 mt-3">
          <strong>Request Rejected:</strong> Locked quantity was returned to the available pool.
        </div>`;
    } else if (req.status === "cancelled") {
      statusCallout = `
        <div class="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-600 mt-3">
          <strong>Cancelled:</strong> ${escapeHtml(req.notes || "This request is no longer active.")}
        </div>`;
    }

    return `
      <div class="bg-white p-5 rounded-xl border border-slate-200/90 shadow-sm space-y-2">
        <div class="flex justify-between items-start gap-2">
          <div>
            <h4 class="font-bold text-slate-900 text-base">${escapeHtml(req.food_name)}</h4>
            <p class="text-xs text-slate-500">From ${escapeHtml(req.donor_name)} &bull; ${escapeHtml(req.pickup_address)}</p>
          </div>
          <span class="text-xs font-bold px-2.5 py-1 rounded-full ${req.status === 'approved' ? 'bg-emerald-100 text-emerald-800' : req.status === 'pending' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600'}">
            ${escapeHtml(req.status).toUpperCase()}
          </span>
        </div>

        <div class="text-xs text-slate-600 flex items-center justify-between">
          <span>Requested: <strong class="text-emerald-700">${formatKg(req.requested_quantity)}</strong></span>
          <span class="text-slate-400">${new Date(req.created_at).toLocaleString()}</span>
        </div>

        ${statusCallout}

        ${req.status === "pending" ? `
          <div class="pt-2 flex justify-end">
            <button onclick="cancelMyRequest('${req.id}')" class="text-xs text-rose-600 hover:text-rose-800 font-semibold flex items-center gap-1">
              <i data-lucide="trash-2" class="w-3.5 h-3.5"></i> Cancel Request & Release kg
            </button>
          </div>` : ""}
      </div>`;
  }).join("");

  lucide.createIcons();
}

async function cancelMyRequest(requestId) {
  const { data, error } = await sb.rpc("cancel_food_request", { p_request_id: requestId });
  if (error) {
    showToast(error.message || "Could not cancel request.", "error");
    return;
  }
  showToast(`Request cancelled. ${formatKg(data.requested_quantity)} released.`, "info");
  renderMyRequestsList();
}

// ==============================================================================
// 7. IMPACT DASHBOARD
// ==============================================================================

async function renderImpactDashboard() {
  const { data, error } = await sb.rpc("get_impact_stats");
  if (error) {
    showToast("Error loading impact metrics: " + error.message, "error");
    return;
  }

  const totalPosts = Number(data?.total_posts || 0);
  const totalRescuedKg = Number(data?.total_rescued_kg || 0);
  const successfulRequests = Number(data?.successful_requests || 0);
  const co2AvoidedKg = Math.round(totalRescuedKg * 2.5);

  document.getElementById("statTotalPosts").textContent = totalPosts;
  document.getElementById("statRescuedQuantity").textContent = formatKg(totalRescuedKg);
  document.getElementById("statSuccessfulRequests").textContent = successfulRequests;
  document.getElementById("statCO2Saved").textContent = `${co2AvoidedKg} kg`;

  const areaContainer = document.getElementById("areaStatsList");
  const areas = data?.areas || [];
  if (areas.length === 0) {
    areaContainer.innerHTML = `<p class="text-xs text-slate-400">No food posts recorded yet. Be the first Hosur donor!</p>`;
  } else {
    const maxKg = Math.max(1, ...areas.map(a => Number(a.total_kg || 0)));
    areaContainer.innerHTML = areas.map(a => {
      const kg = Number(a.total_kg || 0);
      const pct = Math.round((kg / maxKg) * 100);
      return `
        <div>
          <div class="flex justify-between text-xs font-semibold text-slate-700 mb-1">
            <span>${escapeHtml(a.area)}</span>
            <span class="text-emerald-700 font-bold">${formatKg(kg)}</span>
          </div>
          <div class="w-full bg-slate-100 rounded-full h-2">
            <div class="bg-emerald-600 h-2 rounded-full" style="width: ${pct}%"></div>
          </div>
        </div>`;
    }).join("");
  }

  const recentContainer = document.getElementById("recentActivityList");
  const recent = data?.recent || [];
  if (recent.length === 0) {
    recentContainer.innerHTML = `<p class="text-slate-400">No approved rescues recorded yet.</p>`;
  } else {
    recentContainer.innerHTML = recent.map(r => `
      <div class="flex items-center gap-3 p-2.5 rounded-lg bg-emerald-50/50 border border-emerald-100">
        <div class="w-7 h-7 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
          <i data-lucide="check" class="w-4 h-4"></i>
        </div>
        <div>
          <p class="font-semibold text-slate-800">${escapeHtml(r.receiver_name)} rescued ${formatKg(r.requested_quantity)} of ${escapeHtml(r.food_name)}</p>
          <p class="text-[10px] text-slate-400">${new Date(r.created_at).toLocaleString()} &bull; ${escapeHtml(r.receiver_area)}</p>
        </div>
      </div>`).join("");
  }

  lucide.createIcons();
}

// ==============================================================================
// 8. ADMIN MODERATION PANEL
// ==============================================================================

function filterAdminTable(filter) {
  adminTableFilter = filter;
  ["all", "active", "claimed", "expired"].forEach(f => {
    const btn = document.getElementById(`admin-filter-${f}`);
    if (btn) {
      btn.className = f === filter
        ? "px-3 py-1 text-xs font-bold rounded-lg bg-slate-900 text-white"
        : "px-3 py-1 text-xs font-medium rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200";
    }
  });
  renderAdminPanel();
}

async function renderAdminPanel() {
  if (!isAdminUser()) return;
  const tableBody = document.getElementById("adminFoodPostsTable");
  if (!tableBody) return;

  await triggerExpiryCleanup();

  const { data, error } = await sb
    .from("food_posts")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    showToast("Error loading admin table: " + error.message, "error");
    return;
  }

  let filtered = data || [];
  if (adminTableFilter === "active") filtered = filtered.filter(p => p.status === "active");
  if (adminTableFilter === "claimed") filtered = filtered.filter(p => p.status === "fully_claimed");
  if (adminTableFilter === "expired") filtered = filtered.filter(p => p.status === "expired");

  if (filtered.length === 0) {
    tableBody.innerHTML = `<tr><td colspan="6" class="px-4 py-8 text-center text-slate-400">No food posts match this filter.</td></tr>`;
    return;
  }

  tableBody.innerHTML = filtered.map(post => {
    const expDate = new Date(post.expiry_date);
    const isPast = new Date() >= expDate;
    return `
      <tr class="hover:bg-slate-50 transition">
        <td class="px-4 py-3 font-semibold text-slate-900">${escapeHtml(post.food_name)}</td>
        <td class="px-4 py-3">
          <p class="font-medium text-slate-800">${escapeHtml(post.donor_name)}</p>
          <p class="text-[11px] text-slate-500">${escapeHtml(post.donor_phone || "No phone")} &bull; ${escapeHtml(post.area)}</p>
        </td>
        <td class="px-4 py-3">
          <span class="text-emerald-700 font-bold">${formatKg(post.available_quantity)} avail</span> /
          <span class="text-amber-600 font-medium">${formatKg(post.locked_quantity)} lock</span> /
          <span class="text-slate-500">${formatKg(post.approved_quantity)} appr</span>
        </td>
        <td class="px-4 py-3 ${isPast ? 'text-rose-600 font-bold' : 'text-slate-600'}">
          ${expDate.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} (${expDate.toLocaleDateString()})
        </td>
        <td class="px-4 py-3">
          <span class="px-2 py-0.5 text-[11px] font-bold rounded-full ${post.status === 'active' ? 'bg-emerald-100 text-emerald-800' : post.status === 'expired' ? 'bg-rose-100 text-rose-800' : 'bg-slate-100 text-slate-600'}">
            ${escapeHtml(post.status).toUpperCase().replace("_", " ")}
          </span>
        </td>
        <td class="px-4 py-3 text-right">
          <button onclick="adminDeletePost('${post.id}')" class="px-2.5 py-1 text-xs text-rose-600 hover:text-rose-800 hover:bg-rose-50 rounded-lg transition font-semibold">
            Delete Post
          </button>
        </td>
      </tr>`;
  }).join("");

  lucide.createIcons();
}

async function adminDeletePost(postId) {
  if (!confirm("Delete this food post permanently?")) return;
  const { error } = await sb.from("food_posts").delete().eq("id", postId);
  if (error) {
    showToast("Could not delete post: " + error.message, "error");
    return;
  }
  showToast("Post deleted by Administrator.", "info");
  renderAdminPanel();
}

async function cleanExpiredFoodPosts() {
  const { data, error } = await sb.rpc("expire_overdue_posts");
  if (error) {
    showToast("Cleanup failed: " + error.message, "error");
    return;
  }
  showToast(`Expired posts checked. Cancelled ${data || 0} overdue pending requests.`, "info");
  renderAdminPanel();
}

// ==============================================================================
// 9. HELPERS
// ==============================================================================

function setButtonLoading(btn, loading, text) {
  if (!btn) return;
  btn.disabled = loading;
  btn.classList.toggle("opacity-70", loading);
  btn.classList.toggle("cursor-not-allowed", loading);
  if (text) btn.textContent = text;
}

function showToast(message, type = "info") {
  const container = document.getElementById("toastContainer");
  if (!container) return;

  const toast = document.createElement("div");
  toast.className = `toast-slide-in pointer-events-auto p-4 rounded-xl shadow-lg border text-xs font-semibold flex items-center justify-between gap-3 text-white ${
    type === "success" ? "bg-emerald-700 border-emerald-600" :
    type === "error" ? "bg-rose-700 border-rose-600" :
    "bg-slate-800 border-slate-700"
  }`;

  toast.innerHTML = `
    <span>${escapeHtml(message)}</span>
    <button onclick="this.parentElement.remove()" class="text-white/80 hover:text-white text-base leading-none">&times;</button>
  `;

  container.appendChild(toast);
  setTimeout(() => toast.remove(), 5000);
}

function toggleMobileMenu() {
  const menu = document.getElementById("mobileMenu");
  if (menu) menu.classList.toggle("hidden");
}

function escapeHtml(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function refreshData() {
  renderCurrentView();
  showToast("Live listings refreshed.", "info");
}

// ==============================================================================
// 10. INITIALIZATION
// ==============================================================================

document.addEventListener("DOMContentLoaded", async () => {
  lucide.createIcons();
  if (!initSupabase()) return;

  // Listen for auth session updates (login/logout in another tab, etc.)
  sb.auth.onAuthStateChange(async (_event, session) => {
    currentSession = session;
    if (session?.user) {
      await loadUserProfile(session.user);
    } else {
      currentProfile = null;
      updateNavbarSessionUi();
    }
  });

  try {
    const { data: { session } } = await sb.auth.getSession();
    currentSession = session;
    if (session?.user) {
      await loadUserProfile(session.user);
    }
    await triggerExpiryCleanup();
    setDbStatus("Supabase Live", true);
  } catch (e) {
    console.error("Init error:", e);
    setDbStatus("DB Setup Needed", false);
  }

  navigateView("home");
});
