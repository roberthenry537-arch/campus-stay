// API Helper with CSRF support for Django session authentication
function getCookie(name) {
  const value = `; ${document.cookie}`;
  const parts = value.split(`; ${name}=`);
  if (parts.length === 2) return decodeURIComponent(parts.pop().split(";").shift());
  return "";
}

async function ensureCsrfToken() {
  let token = getCookie("csrftoken");
  if (!token) {
    await fetch("/api/csrf/", { credentials: "include" });
    token = getCookie("csrftoken");
  }
  return token;
}

async function apiRequest(url, options = {}) {
  const method = (options.method || "GET").toUpperCase();
  const headers = { ...(options.headers || {}) };

  if (!["GET", "HEAD", "OPTIONS"].includes(method)) {
    const csrftoken = await ensureCsrfToken();
    if (csrftoken) {
      headers["X-CSRFToken"] = csrftoken;
    }
  }

  const isFormData = options.body instanceof FormData;
  if (!isFormData && options.body && typeof options.body !== "string") {
    headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(options.body);
  }

  const response = await fetch(url, {
    credentials: "include",
    ...options,
    headers,
  });

  const contentType = response.headers.get("content-type") || "";
  const data = contentType.includes("application/json")
    ? await response.json()
    : null;

  if (!response.ok) {
    const message =
      (data && (data.detail || JSON.stringify(data))) ||
      `Request failed (${response.status})`;
    throw new Error(message);
  }

  return data;
}

// 1. Live Backend State
let villas = [];
let rooms = [];
let caretakers = [];
let bookingRecords = [];
let currentUser = null; // null = Student Visitor | object = logged-in Caretaker or Admin
let selectedRoomId = null;
let pendingPhotoFile = null;
let pendingPhotoPreviewUrl = null;

// Auto-Sliding Villa Showcase State
let showcaseSlides = [];
let currentSlideIndex = 0;
let showcaseTimerId = null;

// 2. Grab HTML Elements
const roomsGrid = document.getElementById("roomsGrid");
const villaFilter = document.getElementById("villaFilter");
const rowFilter = document.getElementById("rowFilter");
const statusFilter = document.getElementById("statusFilter");
const roomCount = document.getElementById("roomCount");
const viewTitle = document.getElementById("viewTitle");

const villaShowcase = document.getElementById("villaShowcase");
const showcaseViewport = document.getElementById("showcaseViewport");
const showcaseTrack = document.getElementById("showcaseTrack");
const showcaseDots = document.getElementById("showcaseDots");
const showcaseCountBadge = document.getElementById("showcaseCountBadge");
const prevSlideBtn = document.getElementById("prevSlideBtn");
const nextSlideBtn = document.getElementById("nextSlideBtn");

const portalAuthBtn = document.getElementById("portalAuthBtn");
const loggedInUserBadge = document.getElementById("loggedInUserBadge");
const loginModal = document.getElementById("loginModal");
const closeLoginModal = document.getElementById("closeLoginModal");
const loginForm = document.getElementById("loginForm");
const loginUsernameInput = document.getElementById("loginUsername");
const loginPasswordInput = document.getElementById("loginPassword");
const loginErrorMsg = document.getElementById("loginErrorMsg");

// Admin & Caretaker Dashboard elements
const adminPanel = document.getElementById("adminPanel");
const createCaretakerForm = document.getElementById("createCaretakerForm");
const caretakersDirectory = document.getElementById("caretakersDirectory");

const caretakerDashboard = document.getElementById("caretakerDashboard");
const caretakerProfileBanner = document.getElementById("caretakerProfileBanner");
const addRoomForm = document.getElementById("addRoomForm");
const newVillaNameInput = document.getElementById("newVillaName");
const newRoomRowSelect = document.getElementById("newRoomRow");
const newRoomNumberInput = document.getElementById("newRoomNumber");
const newRoomTypeInput = document.getElementById("newRoomType");
const newRoomPriceInput = document.getElementById("newRoomPrice");
const newRoomFeaturesInput = document.getElementById("newRoomFeatures");

const editRoomForm = document.getElementById("editRoomForm");
const editRoomSelect = document.getElementById("editRoomSelect");
const editRoomPriceInput = document.getElementById("editRoomPrice");
const editRoomFeaturesInput = document.getElementById("editRoomFeatures");

const uploadRoomSelect = document.getElementById("uploadRoomSelect");
const roomPhotoInput = document.getElementById("roomPhotoInput");
const savePhotoBtn = document.getElementById("savePhotoBtn");
const removePhotoBtn = document.getElementById("removePhotoBtn");
const photoPreviewBox = document.getElementById("photoPreviewBox");
const photoPreviewImg = document.getElementById("photoPreviewImg");
const recordsList = document.getElementById("recordsList");

// Booking modal elements
const bookingModal = document.getElementById("bookingModal");
const closeModal = document.getElementById("closeModal");
const modalTitle = document.getElementById("modalTitle");
const modalDetails = document.getElementById("modalDetails");
const bookingForm = document.getElementById("bookingForm");
const bookingFormError = document.getElementById("bookingFormError");
const paystackBtn = document.getElementById("paystackBtn");
const reserveWhatsAppBtn = document.getElementById("reserveWhatsAppBtn");
const confirmationBox = document.getElementById("confirmationBox");
const confirmationHeading = document.getElementById("confirmationHeading");
const confirmationDetails = document.getElementById("confirmationDetails");
const confirmationActions = document.getElementById("confirmationActions");
const doneModalBtn = document.getElementById("doneModalBtn");

// 3. Normalization & Helpers
function normalizeProfile(apiProfile) {
  if (!apiProfile) return null;
  const isAdmin = Boolean(apiProfile.is_super_admin);
  return {
    id: apiProfile.id,
    username: apiProfile.username,
    role: isAdmin ? "admin" : "caretaker",
    fullName: apiProfile.full_name || apiProfile.username,
    villaId: apiProfile.villa,
    villa: isAdmin ? "ALL" : apiProfile.villa_name || "Assigned Villa",
    phone: apiProfile.phone || "",
    whatsappNumber: apiProfile.whatsapp_number || apiProfile.phone || "",
    photo: apiProfile.profile_photo_url || apiProfile.profile_photo || null,
    isSuperAdmin: isAdmin,
  };
}

function normalizeRoom(apiRoom) {
  return {
    id: apiRoom.id,
    villaId: apiRoom.villa,
    villa: apiRoom.villa_name,
    row: apiRoom.row,
    roomNumber: apiRoom.room_number,
    type: apiRoom.room_type,
    price: Number(apiRoom.price),
    features: apiRoom.features,
    photo: apiRoom.photo_url || apiRoom.photo || null,
    isBooked: Boolean(apiRoom.is_booked),
    bookedBy: apiRoom.booked_by_name || null,
  };
}

function getManagedRooms() {
  if (!currentUser) return [];
  if (currentUser.role === "admin") return rooms;
  return rooms.filter(
    (r) =>
      (currentUser.villaId && Number(r.villaId) === Number(currentUser.villaId)) ||
      r.villa.toLowerCase() === currentUser.villa.toLowerCase()
  );
}

function getCaretakerForVilla(room) {
  return caretakers.find(
    (ct) =>
      (room.villaId && ct.villa && Number(ct.villa) === Number(room.villaId)) ||
      (ct.villa_name && ct.villa_name.toLowerCase() === room.villa.toLowerCase())
  );
}

function buildWhatsAppUrl(rawPhone, message) {
  if (!rawPhone) return null;
  let digits = String(rawPhone).replace(/\D/g, "");
  if (!digits) return null;
  if (digits.startsWith("0")) {
    digits = `234${digits.slice(1)}`;
  } else if (!digits.startsWith("234") && digits.length === 10) {
    digits = `234${digits}`;
  }
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

function getPaymentBadgeHtml(paymentStatus) {
  const statusUpper = String(paymentStatus || "").toUpperCase();
  if (!statusUpper) return "";
  const isPaid = statusUpper === "PAID";
  const badgeClass = isPaid ? "payment-badge paid" : "payment-badge pending";
  const label = isPaid ? "PAID" : "PENDING";
  return `<span class="${badgeClass}">${label}</span>`;
}

function showBookingError(message) {
  if (!bookingFormError) return;
  bookingFormError.textContent = message;
  bookingFormError.classList.remove("hidden");
}

function clearBookingError() {
  if (!bookingFormError) return;
  bookingFormError.textContent = "";
  bookingFormError.classList.add("hidden");
}

async function refreshPublicData() {
  const [villasData, roomsData, caretakersData] = await Promise.all([
    apiRequest("/api/villas/"),
    apiRequest("/api/rooms/"),
    apiRequest("/api/caretakers/"),
  ]);
  villas = Array.isArray(villasData) ? villasData : [];
  rooms = Array.isArray(roomsData) ? roomsData.map(normalizeRoom) : [];
  caretakers = Array.isArray(caretakersData) ? caretakersData : [];
}

async function refreshBookings() {
  if (!currentUser) {
    bookingRecords = [];
    return;
  }
  const data = await apiRequest("/api/bookings/");
  bookingRecords = Array.isArray(data) ? data : [];
}

// 4. Sync Villa Filter Dropdown
function syncVillaFilterOptions() {
  if (!villaFilter) return;
  const previousSelection = villaFilter.value;
  const villaNames = villas.length
    ? villas.map((v) => v.name)
    : [...new Set(rooms.map((r) => r.villa))];

  villaFilter.innerHTML = `<option value="all">All Villas</option>`;
  villaNames.forEach((villa) => {
    const option = document.createElement("option");
    option.value = villa;
    option.textContent = villa;
    villaFilter.appendChild(option);
  });

  if (previousSelection && [...villaFilter.options].some((opt) => opt.value === previousSelection)) {
    villaFilter.value = previousSelection;
  } else if (villaNames.includes("Shiloh Estate")) {
    villaFilter.value = "Shiloh Estate";
  }
}

// 5. Super Admin: Render Caretaker Directory & Add Villa/Caretaker
function renderCaretakersDirectory() {
  if (!caretakersDirectory) return;
  const staffOnly = caretakers.filter((ct) => !ct.is_super_admin);
  caretakersDirectory.innerHTML = "";

  if (staffOnly.length === 0) {
    caretakersDirectory.innerHTML = `<p class="upload-hint">No caretaker profiles created yet.</p>`;
    return;
  }

  staffOnly.forEach((ct) => {
    const fullName = ct.full_name || ct.username;
    const photoUrl = ct.profile_photo_url || ct.profile_photo;
    const avatarMarkup = photoUrl
      ? `<img src="${photoUrl}" alt="${fullName}" class="caretaker-avatar" onerror="this.style.display='none'" />`
      : `<div class="caretaker-avatar">${fullName.charAt(0).toUpperCase()}</div>`;

    const contactNumber = ct.whatsapp_number || ct.phone || "N/A";
    const row = document.createElement("div");
    row.className = "caretaker-row-card";
    row.innerHTML = `
      ${avatarMarkup}
      <div>
        <strong>${fullName}</strong> — <span>${ct.villa_name || "Unassigned"}</span><br />
        WhatsApp / Phone: ${contactNumber} • Login: <code>${ct.username}</code>
      </div>
    `;
    caretakersDirectory.appendChild(row);
  });
}

if (createCaretakerForm) {
  createCaretakerForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const villaName = document.getElementById("ctVilla").value.trim();
    if (!villaName) return;

    try {
      let matchedVilla = villas.find(
        (v) => v.name.toLowerCase() === villaName.toLowerCase()
      );
      if (!matchedVilla) {
        matchedVilla = await apiRequest("/api/villas/", {
          method: "POST",
          body: { name: villaName, area_note: "Added via Super Admin portal" },
        });
        await refreshPublicData();
        syncVillaFilterOptions();
        renderRooms();
        alert(`Villa "${matchedVilla.name}" created in database!`);
      } else {
        alert(
          `Villa "${matchedVilla.name}" already exists. Create caretaker user logins in Django Admin (/admin/) and assign their villa there.`
        );
      }
      createCaretakerForm.reset();
    } catch (err) {
      alert(err.message);
    }
  });
}

// 6. Caretaker Profile Banner & Photo Self-Update
function renderCaretakerBanner() {
  if (!caretakerProfileBanner || !currentUser) return;

  const avatarMarkup = currentUser.photo
    ? `<img src="${currentUser.photo}" alt="${currentUser.fullName}" class="profile-banner-avatar" onerror="this.style.display='none'" />`
    : `<div class="profile-banner-avatar">${currentUser.fullName.charAt(0).toUpperCase()}</div>`;

  const contactLabel = currentUser.whatsappNumber || currentUser.phone || "N/A";
  caretakerProfileBanner.innerHTML = `
    <div class="profile-banner-info">
      ${avatarMarkup}
      <div>
        <strong>${currentUser.fullName}</strong> (${currentUser.role === "admin" ? "All Villas" : currentUser.villa})<br />
        <small>WhatsApp / Phone: ${contactLabel} • Username: ${currentUser.username}</small>
      </div>
    </div>
    <div>
      <label class="file-label" for="myAvatarInput">Update My Profile Picture: </label>
      <input type="file" id="myAvatarInput" accept="image/*" />
    </div>
  `;

  const myAvatarInput = document.getElementById("myAvatarInput");
  if (myAvatarInput) {
    myAvatarInput.addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (!file || !file.type.startsWith("image/")) return;

      try {
        const formData = new FormData();
        formData.append("profile_photo", file);
        const res = await apiRequest("/api/caretakers/me/", {
          method: "PATCH",
          body: formData,
        });
        currentUser = normalizeProfile(res.profile);
        await refreshPublicData();
        renderCaretakerBanner();
        renderCaretakersDirectory();
        renderRooms();
        alert("Your profile picture has been updated!");
      } catch (err) {
        alert(err.message);
      }
    });
  }
}

// 7. Populate Caretaker Dropdowns (Scoped strictly to their assigned villa)
function populateScopedRoomDropdowns() {
  const managedRooms = getManagedRooms();

  if (editRoomSelect) {
    const prevEdit = editRoomSelect.value;
    editRoomSelect.innerHTML = "";
    managedRooms.forEach((room) => {
      const opt = document.createElement("option");
      opt.value = String(room.id);
      opt.textContent = `${room.villa} — ${room.roomNumber} (Row ${room.row})`;
      editRoomSelect.appendChild(opt);
    });
    if (prevEdit && managedRooms.some((r) => String(r.id) === String(prevEdit))) {
      editRoomSelect.value = prevEdit;
    }
    loadSelectedRoomIntoEditForm();
  }

  if (uploadRoomSelect) {
    const prevUpload = uploadRoomSelect.value;
    uploadRoomSelect.innerHTML = "";
    managedRooms.forEach((room) => {
      const opt = document.createElement("option");
      opt.value = String(room.id);
      opt.textContent = `${room.villa} — ${room.roomNumber} (Row ${room.row})${room.photo ? " [Has Photo]" : ""}`;
      uploadRoomSelect.appendChild(opt);
    });
    if (prevUpload && managedRooms.some((r) => String(r.id) === String(prevUpload))) {
      uploadRoomSelect.value = prevUpload;
    }
    syncPreviewWithSelectedRoom();
  }

  if (newVillaNameInput && currentUser) {
    if (currentUser.role === "caretaker") {
      newVillaNameInput.value = currentUser.villa;
      newVillaNameInput.readOnly = true;
    } else {
      newVillaNameInput.value = "";
      newVillaNameInput.readOnly = false;
    }
  }
}

function loadSelectedRoomIntoEditForm() {
  if (!editRoomSelect) return;
  const room = rooms.find((r) => String(r.id) === String(editRoomSelect.value));
  if (!room) return;
  if (editRoomPriceInput) editRoomPriceInput.value = room.price;
  if (editRoomFeaturesInput) editRoomFeaturesInput.value = room.features;
}

if (editRoomSelect) {
  editRoomSelect.addEventListener("change", loadSelectedRoomIntoEditForm);
}

if (editRoomForm) {
  editRoomForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const room = rooms.find((r) => String(r.id) === String(editRoomSelect.value));
    if (!room) return;

    const updatedPrice = Number(editRoomPriceInput.value);
    const updatedFeatures = editRoomFeaturesInput.value.trim();
    if (!updatedPrice || updatedPrice < 1000 || !updatedFeatures) return;

    try {
      await apiRequest(`/api/rooms/${room.id}/`, {
        method: "PATCH",
        body: {
          price: updatedPrice,
          features: updatedFeatures,
        },
      });
      await refreshPublicData();
      renderRooms();
      alert(`Updated ${room.villa} — ${room.roomNumber}!`);
    } catch (err) {
      alert(err.message);
    }
  });
}

if (addRoomForm) {
  addRoomForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const villaName =
      currentUser && currentUser.role === "caretaker"
        ? currentUser.villa
        : newVillaNameInput.value.trim();
    const row = newRoomRowSelect.value;
    const roomNumber = newRoomNumberInput.value.trim();
    const type = newRoomTypeInput.value.trim();
    const price = Number(newRoomPriceInput.value);
    const features = newRoomFeaturesInput.value.trim();

    if (!villaName || !roomNumber || !type || !price || price < 1000 || !features) return;

    try {
      let targetVilla = villas.find(
        (v) => v.name.toLowerCase() === villaName.toLowerCase()
      );
      if (!targetVilla && currentUser && currentUser.role === "admin") {
        targetVilla = await apiRequest("/api/villas/", {
          method: "POST",
          body: { name: villaName },
        });
      }
      if (!targetVilla) {
        alert(`Villa "${villaName}" was not found.`);
        return;
      }

      await apiRequest("/api/rooms/", {
        method: "POST",
        body: {
          villa: targetVilla.id,
          row,
          room_number: roomNumber,
          room_type: type,
          price,
          features,
        },
      });

      addRoomForm.reset();
      await refreshPublicData();
      syncVillaFilterOptions();
      populateScopedRoomDropdowns();
      renderRooms();
      alert(`Added ${roomNumber} to ${targetVilla.name}!`);
    } catch (err) {
      alert(err.message);
    }
  });
}

// Photo upload handlers
function syncPreviewWithSelectedRoom() {
  if (!uploadRoomSelect || !photoPreviewImg || !photoPreviewBox) return;
  const room = rooms.find((r) => String(r.id) === String(uploadRoomSelect.value));

  if (pendingPhotoPreviewUrl) {
    photoPreviewImg.src = pendingPhotoPreviewUrl;
    photoPreviewBox.classList.remove("hidden");
  } else if (room && room.photo) {
    photoPreviewImg.src = room.photo;
    photoPreviewBox.classList.remove("hidden");
  } else {
    photoPreviewImg.removeAttribute("src");
    photoPreviewBox.classList.add("hidden");
  }
}

if (roomPhotoInput) {
  roomPhotoInput.addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) {
      pendingPhotoFile = null;
      pendingPhotoPreviewUrl = null;
      syncPreviewWithSelectedRoom();
      return;
    }
    if (!file.type.startsWith("image/")) {
      alert("Please choose a valid image file (JPG, PNG, WEBP).");
      roomPhotoInput.value = "";
      return;
    }
    pendingPhotoFile = file;
    const reader = new FileReader();
    reader.onload = () => {
      pendingPhotoPreviewUrl = reader.result;
      syncPreviewWithSelectedRoom();
    };
    reader.readAsDataURL(file);
  });
}

if (uploadRoomSelect) {
  uploadRoomSelect.addEventListener("change", () => {
    pendingPhotoFile = null;
    pendingPhotoPreviewUrl = null;
    if (roomPhotoInput) roomPhotoInput.value = "";
    syncPreviewWithSelectedRoom();
  });
}

if (savePhotoBtn) {
  savePhotoBtn.addEventListener("click", async () => {
    const targetRoom = rooms.find(
      (r) => String(r.id) === String(uploadRoomSelect.value)
    );
    if (!targetRoom || !pendingPhotoFile) {
      alert("Please choose a picture file first.");
      return;
    }

    try {
      const formData = new FormData();
      formData.append("photo", pendingPhotoFile);
      await apiRequest(`/api/rooms/${targetRoom.id}/`, {
        method: "PATCH",
        body: formData,
      });

      pendingPhotoFile = null;
      pendingPhotoPreviewUrl = null;
      if (roomPhotoInput) roomPhotoInput.value = "";
      await refreshPublicData();
      populateScopedRoomDropdowns();
      renderRooms();
      alert(`Photo saved for ${targetRoom.villa} — ${targetRoom.roomNumber}!`);
    } catch (err) {
      alert(err.message);
    }
  });
}

if (removePhotoBtn) {
  removePhotoBtn.addEventListener("click", async () => {
    const targetRoom = rooms.find(
      (r) => String(r.id) === String(uploadRoomSelect.value)
    );
    if (!targetRoom) return;

    try {
      await apiRequest(`/api/rooms/${targetRoom.id}/`, {
        method: "PATCH",
        body: { photo: null },
      });
      pendingPhotoFile = null;
      pendingPhotoPreviewUrl = null;
      if (roomPhotoInput) roomPhotoInput.value = "";
      await refreshPublicData();
      populateScopedRoomDropdowns();
      renderRooms();
    } catch (err) {
      alert(err.message);
    }
  });
}

// 8. Render Scoped Bookings & Waitlist Log
function renderRecords() {
  if (!recordsList || !currentUser) return;
  recordsList.innerHTML = "";

  if (bookingRecords.length === 0) {
    recordsList.innerHTML = `<p class="upload-hint">No bookings or waitlist entries recorded for this villa yet.</p>`;
    return;
  }

  bookingRecords.forEach((entry) => {
    const item = document.createElement("div");
    item.className = "record-item";
    const formattedDate = entry.created_at
      ? new Date(entry.created_at).toLocaleString()
      : "";
    const whatsappLine = entry.student_whatsapp
      ? `WhatsApp: ${entry.student_whatsapp} • `
      : "";
    const badgeHtml = getPaymentBadgeHtml(entry.payment_status);
    const refText = entry.payment_reference
      ? ` <code>${entry.payment_reference}</code>`
      : "";

    item.innerHTML = `
      <div class="record-top-row">
        <strong>${entry.entry_type}: ${entry.villa_name} (${entry.room_number})</strong>
        ${badgeHtml}
      </div>
      Student: ${entry.student_name} (${entry.student_dept})<br />
      ${whatsappLine}Phone: ${entry.student_phone}<br />
      Amount: ₦${Number(entry.price_at_booking).toLocaleString()}${refText} • <small>${formattedDate}</small>
    `;
    recordsList.appendChild(item);
  });
}

// 9. Full-Width Top Auto-Sliding Villa Showcase
function stopShowcaseAutoSlide() {
  if (showcaseTimerId) {
    clearInterval(showcaseTimerId);
    showcaseTimerId = null;
  }
}

function goToShowcaseSlide(index) {
  if (!showcaseTrack || showcaseSlides.length === 0) return;
  const total = showcaseSlides.length;
  currentSlideIndex = ((index % total) + total) % total;
  showcaseTrack.style.transform = `translateX(-${currentSlideIndex * 100}%)`;

  if (showcaseDots) {
    const dots = showcaseDots.querySelectorAll(".showcase-dot");
    dots.forEach((dot, idx) => {
      dot.classList.toggle("active", idx === currentSlideIndex);
    });
  }
}

function startShowcaseAutoSlide() {
  stopShowcaseAutoSlide();
  if (showcaseSlides.length <= 1) return;
  showcaseTimerId = setInterval(() => {
    goToShowcaseSlide(currentSlideIndex + 1);
  }, 4000); // slides automatically every 4 seconds
}

function syncShowcaseDots(count) {
  if (!showcaseDots) return;
  showcaseDots.innerHTML = Array.from({ length: count })
    .map(
      (_, idx) =>
        `<button type="button" class="showcase-dot ${idx === 0 ? "active" : ""}" aria-label="Go to slide ${idx + 1}" onclick="goToShowcaseSlide(${idx})"></button>`
    )
    .join("");
}

function handleBrokenShowcaseSlide(imgEl) {
  const slideEl = imgEl.closest(".showcase-slide");
  if (slideEl) {
    slideEl.remove();
  }
  const remainingCount = showcaseTrack
    ? showcaseTrack.querySelectorAll(".showcase-slide").length
    : 0;

  if (remainingCount === 0) {
    stopShowcaseAutoSlide();
    showcaseSlides = [];
    if (villaShowcase) villaShowcase.classList.add("hidden");
    if (showcaseDots) showcaseDots.innerHTML = "";
    return;
  }

  showcaseSlides = Array.from({ length: remainingCount });
  if (showcaseCountBadge) {
    showcaseCountBadge.textContent = `${remainingCount} Photo ${remainingCount === 1 ? "Room" : "Rooms"}`;
  }
  if (prevSlideBtn) {
    prevSlideBtn.classList.toggle("hidden", remainingCount <= 1);
  }
  if (nextSlideBtn) {
    nextSlideBtn.classList.toggle("hidden", remainingCount <= 1);
  }
  syncShowcaseDots(remainingCount);
  goToShowcaseSlide(0);
  startShowcaseAutoSlide();
}

function renderVillaShowcase() {
  if (!villaShowcase || !showcaseTrack) return;

  // Pick rooms that have photos; prioritize available rooms first
  const roomsWithPhotos = rooms.filter((r) => Boolean(r.photo));
  const availableWithPhotos = roomsWithPhotos.filter((r) => !r.isBooked);
  showcaseSlides =
    availableWithPhotos.length > 0 ? availableWithPhotos : roomsWithPhotos;

  stopShowcaseAutoSlide();
  currentSlideIndex = 0;

  if (showcaseSlides.length === 0) {
    villaShowcase.classList.add("hidden");
    showcaseTrack.innerHTML = "";
    if (showcaseDots) showcaseDots.innerHTML = "";
    return;
  }

  villaShowcase.classList.remove("hidden");

  if (showcaseCountBadge) {
    const label =
      availableWithPhotos.length > 0
        ? `${availableWithPhotos.length} Available w/ Photo`
        : `${showcaseSlides.length} Photo Rooms`;
    showcaseCountBadge.textContent = label;
  }

  showcaseTrack.innerHTML = showcaseSlides
    .map((room) => {
      const statusLabel = room.isBooked ? "Booked" : "Available";
      const statusClass = room.isBooked ? "status-booked" : "status-available";
      const btnText = room.isBooked ? "Join Waitlist" : `Book ${room.roomNumber}`;

      return `
        <div class="showcase-slide">
          <img src="${room.photo}" alt="${room.villa} ${room.roomNumber}" onerror="handleBrokenShowcaseSlide(this)" />
          <div class="showcase-overlay">
            <div class="showcase-meta-top">
              <span class="showcase-villa-pill">${room.villa} • Row ${room.row}</span>
              <span class="status-tag ${statusClass}">${statusLabel}</span>
            </div>
            <h3>${room.roomNumber} — ${room.type}</h3>
            <p>${room.features}</p>
            <div class="showcase-footer-row">
              <span class="showcase-price">₦${room.price.toLocaleString()} / session</span>
              <button
                type="button"
                class="btn-primary showcase-action-btn"
                onclick="openBookingModal(${room.id})"
              >
                ${btnText}
              </button>
            </div>
          </div>
        </div>
      `;
    })
    .join("");

  syncShowcaseDots(showcaseSlides.length);

  if (prevSlideBtn) {
    prevSlideBtn.classList.toggle("hidden", showcaseSlides.length <= 1);
  }
  if (nextSlideBtn) {
    nextSlideBtn.classList.toggle("hidden", showcaseSlides.length <= 1);
  }

  goToShowcaseSlide(0);
  startShowcaseAutoSlide();
}

if (prevSlideBtn) {
  prevSlideBtn.addEventListener("click", () => {
    goToShowcaseSlide(currentSlideIndex - 1);
    startShowcaseAutoSlide();
  });
}

if (nextSlideBtn) {
  nextSlideBtn.addEventListener("click", () => {
    goToShowcaseSlide(currentSlideIndex + 1);
    startShowcaseAutoSlide();
  });
}

if (showcaseViewport) {
  showcaseViewport.addEventListener("mouseenter", stopShowcaseAutoSlide);
  showcaseViewport.addEventListener("mouseleave", startShowcaseAutoSlide);
  showcaseViewport.addEventListener("touchstart", stopShowcaseAutoSlide, { passive: true });
  showcaseViewport.addEventListener("touchend", startShowcaseAutoSlide, { passive: true });
}

// 10. Render Room Cards
function renderRooms() {
  const selectedVilla = villaFilter ? villaFilter.value : "all";
  const selectedRow = rowFilter ? rowFilter.value : "all";
  const selectedStatus = statusFilter ? statusFilter.value : "all";

  const filteredRooms = rooms.filter((room) => {
    if (currentUser && currentUser.role === "caretaker") {
      if (room.villa.toLowerCase() !== currentUser.villa.toLowerCase()) return false;
    } else if (selectedVilla !== "all" && room.villa !== selectedVilla) {
      return false;
    }

    const matchesRow = selectedRow === "all" || room.row === selectedRow;
    const matchesStatus =
      selectedStatus === "all" ||
      (selectedStatus === "available" && !room.isBooked) ||
      (selectedStatus === "booked" && room.isBooked);

    return matchesRow && matchesStatus;
  });

  const availableTotal = filteredRooms.filter((r) => !r.isBooked).length;
  if (roomCount) {
    roomCount.textContent = `${availableTotal} Available / ${filteredRooms.length} Total`;
  }

  if (!roomsGrid) return;
  roomsGrid.innerHTML = "";

  if (filteredRooms.length === 0) {
    roomsGrid.innerHTML = `<p>No rooms match your filter selection.</p>`;
    renderVillaShowcase();
    return;
  }

  filteredRooms.forEach((room) => {
    const card = document.createElement("div");
    card.className = `card ${room.isBooked ? "booked-card" : ""}`;

    const canManageThisRoom =
      currentUser &&
      (currentUser.role === "admin" ||
        room.villa.toLowerCase() === currentUser.villa.toLowerCase());

    let actionButton = "";
    if (canManageThisRoom) {
      actionButton = `
        <button class="btn-outline" style="width:100%" onclick="toggleRoomStatus(${room.id})">
          ${room.isBooked ? "Mark as Vacant (Free)" : "Mark as Occupied"}
        </button>
      `;
    } else if (!room.isBooked) {
      actionButton = `
        <button class="btn-primary" onclick="openBookingModal(${room.id})">
          Book ${room.roomNumber}
        </button>
      `;
    } else {
      actionButton = `
        <button class="btn-waitlist" onclick="openBookingModal(${room.id})">
          Fully Booked — Join Waitlist
        </button>
      `;
    }

    const photoMarkup = room.photo
      ? `<img src="${room.photo}" alt="${room.villa} ${room.roomNumber}" class="room-photo" onerror="this.remove()" />`
      : "";

    const caretaker = getCaretakerForVilla(room);
    let caretakerChipMarkup = "";
    if (caretaker) {
      const ctName = caretaker.full_name || caretaker.username;
      const ctPhoto = caretaker.profile_photo_url || caretaker.profile_photo;
      const ctAvatar = ctPhoto
        ? `<img src="${ctPhoto}" alt="${ctName}" class="caretaker-avatar" onerror="this.style.display='none'" />`
        : `<div class="caretaker-avatar">${ctName.charAt(0).toUpperCase()}</div>`;
      const ctContact = caretaker.whatsapp_number || caretaker.phone || "N/A";

      caretakerChipMarkup = `
        <div class="caretaker-chip">
          ${ctAvatar}
          <div>
            <strong>${ctName}</strong><br />
            <span>Verified Caretaker • ${ctContact}</span>
          </div>
        </div>
      `;
    }

    card.innerHTML = `
      <div>
        ${photoMarkup}
        <div class="card-header">
          <span class="villa-name">${room.villa} • Row ${room.row}</span>
          <span class="status-tag ${room.isBooked ? "status-booked" : "status-available"}">
            ${room.isBooked ? "Booked" : "Available"}
          </span>
        </div>
        <h3 class="room-title">${room.roomNumber} — ${room.type}</h3>
        <p class="room-features">${room.features}</p>
        ${caretakerChipMarkup}
      </div>
      <div>
        <div class="price">₦${room.price.toLocaleString()} <span>/ session</span></div>
        ${actionButton}
      </div>
    `;

    roomsGrid.appendChild(card);
  });

  renderVillaShowcase();
}

// 11. Booking, Paystack & WhatsApp Modal
function getBookingFormValues() {
  const studentName = document.getElementById("studentName")?.value.trim() || "";
  const studentEmail = document.getElementById("studentEmail")?.value.trim() || "";
  const studentWhatsapp = document.getElementById("studentWhatsapp")?.value.trim() || "";
  const rawPhone = document.getElementById("studentPhone")?.value.trim() || "";
  const studentPhone = rawPhone || studentWhatsapp;
  const studentDept = document.getElementById("studentDept")?.value.trim() || "";
  return { studentName, studentEmail, studentWhatsapp, studentPhone, studentDept };
}

function showConfirmation({
  heading,
  room,
  studentName,
  studentWhatsapp,
  studentPhone,
  studentDept,
  statusText,
  reference,
}) {
  if (!confirmationBox || !confirmationHeading || !confirmationDetails) return;

  const caretaker = getCaretakerForVilla(room);
  const caretakerPhone = caretaker ? caretaker.whatsapp_number || caretaker.phone : "";
  const waMessage = `Hello${caretaker ? ` ${caretaker.full_name || ""}` : ""}, I am ${studentName} (${studentDept}). Regarding ${room.villa} — ${room.roomNumber} (₦${room.price.toLocaleString()}/session)${reference ? ` [Ref: ${reference}]` : ""}.`;
  const waUrl = buildWhatsAppUrl(caretakerPhone, waMessage);

  confirmationHeading.textContent = heading;
  confirmationDetails.innerHTML = `
    <strong>Lodge:</strong> ${room.villa} — ${room.roomNumber} (Row ${room.row})<br />
    <strong>Student:</strong> ${studentName} (${studentDept})<br />
    <strong>WhatsApp:</strong> ${studentWhatsapp || studentPhone}<br />
    <strong>Session Fee:</strong> ₦${room.price.toLocaleString()}<br />
    ${reference ? `<strong>Payment Ref:</strong> <code>${reference}</code><br />` : ""}
    <strong>Status:</strong> ${statusText}
  `;

  if (confirmationActions) {
    confirmationActions.innerHTML = waUrl
      ? `<a href="${waUrl}" target="_blank" rel="noopener noreferrer" class="btn-outline btn-whatsapp">Chat Caretaker on WhatsApp</a>`
      : "";
  }

  if (bookingForm) bookingForm.classList.add("hidden");
  confirmationBox.classList.remove("hidden");
}

function openBookingModal(roomId) {
  selectedRoomId = roomId;
  const room = rooms.find((r) => String(r.id) === String(roomId));
  if (!room || !bookingModal) return;

  clearBookingError();
  if (confirmationActions) confirmationActions.innerHTML = "";
  if (bookingForm) {
    bookingForm.reset();
    bookingForm.classList.remove("hidden");
  }
  if (confirmationBox) confirmationBox.classList.add("hidden");

  if (room.isBooked) {
    modalTitle.textContent = `Join Waitlist: ${room.villa} (${room.roomNumber})`;
    modalDetails.textContent = `${room.roomNumber} is currently occupied. Enter your details and WhatsApp number to get notified first when it becomes free.`;
    if (paystackBtn) paystackBtn.classList.add("hidden");
    if (reserveWhatsAppBtn) reserveWhatsAppBtn.textContent = "Join Waitlist";
  } else {
    modalTitle.textContent = `Book ${room.villa} — ${room.roomNumber}`;
    modalDetails.textContent = `${room.type} • ₦${room.price.toLocaleString()} / session`;
    if (paystackBtn) {
      paystackBtn.classList.remove("hidden");
      paystackBtn.disabled = false;
      paystackBtn.textContent = "Pay Online with Paystack";
    }
    if (reserveWhatsAppBtn) {
      reserveWhatsAppBtn.disabled = false;
      reserveWhatsAppBtn.textContent = "Reserve & Chat Caretaker";
    }
  }

  bookingModal.classList.remove("hidden");
}

function closeBookingModal() {
  if (bookingModal) bookingModal.classList.add("hidden");
  clearBookingError();
  if (confirmationActions) confirmationActions.innerHTML = "";
  if (bookingForm) {
    bookingForm.reset();
    bookingForm.classList.remove("hidden");
  }
  if (confirmationBox) confirmationBox.classList.add("hidden");
}

async function handleReserveOrWaitlist() {
  clearBookingError();
  const room = rooms.find((r) => String(r.id) === String(selectedRoomId));
  if (!room) return;

  const { studentName, studentWhatsapp, studentPhone, studentDept } = getBookingFormValues();
  if (!studentName || !studentWhatsapp || !studentDept) {
    showBookingError("Please enter your full name, WhatsApp number, and department/level.");
    return;
  }

  const wasBooked = room.isBooked;
  const entryType = wasBooked ? "WAITLIST" : "BOOKING";

  try {
    if (reserveWhatsAppBtn) reserveWhatsAppBtn.disabled = true;
    await apiRequest("/api/bookings/", {
      method: "POST",
      body: {
        room: room.id,
        entry_type: entryType,
        student_name: studentName,
        student_phone: studentPhone,
        student_whatsapp: studentWhatsapp,
        student_dept: studentDept,
      },
    });

    await refreshPublicData();
    if (currentUser) {
      await refreshBookings();
      renderRecords();
    }
    renderRooms();

    showConfirmation({
      heading: wasBooked ? "Added to Waitlist" : "Room Reservation Recorded",
      room,
      studentName,
      studentWhatsapp,
      studentPhone,
      studentDept,
      statusText: wasBooked
        ? "Waiting for vacancy alert"
        : "Reserved (reach out to caretaker or pay with Paystack)",
    });
  } catch (err) {
    showBookingError(err.message);
  } finally {
    if (reserveWhatsAppBtn) reserveWhatsAppBtn.disabled = false;
  }
}

if (reserveWhatsAppBtn) {
  reserveWhatsAppBtn.addEventListener("click", handleReserveOrWaitlist);
}

if (bookingForm) {
  bookingForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearBookingError();
    const room = rooms.find((r) => String(r.id) === String(selectedRoomId));
    if (!room) return;

    if (room.isBooked) {
      await handleReserveOrWaitlist();
      return;
    }

    const { studentName, studentEmail, studentWhatsapp, studentPhone, studentDept } =
      getBookingFormValues();

    if (!studentName || !studentEmail || !studentWhatsapp || !studentDept) {
      showBookingError(
        "Please fill in your full name, email, WhatsApp number, and department/level for Paystack checkout."
      );
      return;
    }

    const callbackUrl = `${window.location.origin}${window.location.pathname}`;

    try {
      if (paystackBtn) {
        paystackBtn.disabled = true;
        paystackBtn.textContent = "Redirecting to Paystack...";
      }

      const initData = await apiRequest("/api/payments/initialize/", {
        method: "POST",
        body: {
          room: room.id,
          student_name: studentName,
          student_email: studentEmail,
          student_phone: studentPhone,
          student_whatsapp: studentWhatsapp,
          student_dept: studentDept,
          callback_url: callbackUrl,
        },
      });

      if (initData && initData.authorization_url) {
        window.location.href = initData.authorization_url;
      } else {
        throw new Error("Paystack did not return a checkout URL.");
      }
    } catch (err) {
      showBookingError(err.message);
      if (paystackBtn) {
        paystackBtn.disabled = false;
        paystackBtn.textContent = "Pay Online with Paystack";
      }
    }
  });
}

async function verifyPaystackReturnIfPresent() {
  const params = new URLSearchParams(window.location.search);
  const reference = params.get("reference") || params.get("trxref");
  if (!reference) return;

  // Clean URL query parameters so refreshing won't re-trigger verification
  window.history.replaceState({}, document.title, window.location.pathname);

  try {
    const verifyData = await apiRequest(
      `/api/payments/verify/?reference=${encodeURIComponent(reference)}`
    );
    await refreshPublicData();
    if (currentUser) {
      await refreshBookings();
      renderRecords();
    }
    renderRooms();

    const booking = verifyData?.booking || {};
    const matchedRoom =
      rooms.find((r) => String(r.id) === String(booking.room)) ||
      rooms.find((r) => r.roomNumber === booking.room_number);

    if (matchedRoom && bookingModal) {
      selectedRoomId = matchedRoom.id;
      clearBookingError();
      if (bookingForm) bookingForm.classList.add("hidden");
      showConfirmation({
        heading: "Payment Verified & Room Booked",
        room: matchedRoom,
        studentName: booking.student_name || "Student",
        studentWhatsapp: booking.student_whatsapp || booking.student_phone || "",
        studentPhone: booking.student_phone || "",
        studentDept: booking.student_dept || "",
        statusText: "Paid via Paystack • Confirmed",
        reference: verifyData.reference || reference,
      });
      bookingModal.classList.remove("hidden");
    } else {
      alert(`Payment verified (Ref: ${reference}). Your room booking is confirmed!`);
    }
  } catch (err) {
    alert(`Payment verification check: ${err.message}`);
  }
}

// 12. Caretaker & Admin Login / Logout Session
async function applyAuthSession(user) {
  currentUser = user;

  if (!user) {
    bookingRecords = [];
    if (portalAuthBtn) portalAuthBtn.textContent = "Caretaker / Admin Login";
    if (loggedInUserBadge) loggedInUserBadge.classList.add("hidden");
    if (adminPanel) adminPanel.classList.add("hidden");
    if (caretakerDashboard) caretakerDashboard.classList.add("hidden");
    if (viewTitle) viewTitle.textContent = "Available Apartments & Lodges";
    pendingPhotoFile = null;
    pendingPhotoPreviewUrl = null;
    if (roomPhotoInput) roomPhotoInput.value = "";
    renderRooms();
    return;
  }

  if (portalAuthBtn) portalAuthBtn.textContent = "Logout";
  if (loggedInUserBadge) {
    loggedInUserBadge.textContent =
      user.role === "admin" ? "Super Admin" : `${user.fullName} (${user.villa})`;
    loggedInUserBadge.classList.remove("hidden");
  }

  if (adminPanel) {
    adminPanel.classList.toggle("hidden", user.role !== "admin");
  }
  if (caretakerDashboard) {
    caretakerDashboard.classList.remove("hidden");
  }
  if (viewTitle) {
    viewTitle.textContent =
      user.role === "admin"
        ? "All Villas & Rooms (Super Admin Control)"
        : `${user.villa} — Caretaker Room Management`;
  }

  if (user.role === "admin") {
    renderCaretakersDirectory();
  }

  await refreshBookings();
  renderCaretakerBanner();
  populateScopedRoomDropdowns();
  renderRecords();
  renderRooms();
}

if (portalAuthBtn) {
  portalAuthBtn.addEventListener("click", async () => {
    if (currentUser) {
      try {
        await apiRequest("/api/auth/logout/", { method: "POST" });
      } catch (_) {
        // Ignore logout error if session already expired
      }
      await applyAuthSession(null);
    } else if (loginModal) {
      if (loginErrorMsg) loginErrorMsg.classList.add("hidden");
      if (loginForm) loginForm.reset();
      loginModal.classList.remove("hidden");
      if (loginUsernameInput) loginUsernameInput.focus();
    }
  });
}

if (closeLoginModal && loginModal) {
  closeLoginModal.addEventListener("click", () => loginModal.classList.add("hidden"));
}

if (loginForm) {
  loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const enteredUser = loginUsernameInput.value.trim();
    const enteredPass = loginPasswordInput.value;

    try {
      const data = await apiRequest("/api/auth/login/", {
        method: "POST",
        body: {
          username: enteredUser,
          password: enteredPass,
        },
      });
      if (loginErrorMsg) loginErrorMsg.classList.add("hidden");
      if (loginModal) loginModal.classList.add("hidden");
      loginForm.reset();
      await applyAuthSession(normalizeProfile(data.profile));
    } catch (_) {
      if (loginErrorMsg) loginErrorMsg.classList.remove("hidden");
    }
  });
}

async function toggleRoomStatus(roomId) {
  const room = rooms.find((r) => String(r.id) === String(roomId));
  if (!room) return;

  const nextBooked = !room.isBooked;
  try {
    await apiRequest(`/api/rooms/${room.id}/`, {
      method: "PATCH",
      body: {
        is_booked: nextBooked,
        booked_by_name: nextBooked ? "Marked Occupied by Caretaker" : "",
      },
    });
    await refreshPublicData();
    renderRooms();
  } catch (err) {
    alert(err.message);
  }
}

// Close modal & filter listeners
if (closeModal) closeModal.addEventListener("click", closeBookingModal);
if (doneModalBtn) doneModalBtn.addEventListener("click", closeBookingModal);
if (villaFilter) villaFilter.addEventListener("change", renderRooms);
if (rowFilter) rowFilter.addEventListener("change", renderRooms);
if (statusFilter) statusFilter.addEventListener("change", renderRooms);

// Initial load from Django + Neon
(async function initApp() {
  try {
    await ensureCsrfToken();
    await refreshPublicData();
    syncVillaFilterOptions();
    renderRooms();

    try {
      const meData = await apiRequest("/api/caretakers/me/");
      if (meData && meData.authenticated && meData.profile) {
        await applyAuthSession(normalizeProfile(meData.profile));
      }
    } catch (_) {
      // Visitor is not logged in yet
    }

    await verifyPaystackReturnIfPresent();
  } catch (err) {
    if (roomsGrid) {
      roomsGrid.innerHTML = `<p>Could not load rooms from server: ${err.message}</p>`;
    }
  }
})();