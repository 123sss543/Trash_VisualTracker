// app.js
const path = require("path");
const fs = require("fs");
const express = require("express");
const session = require("express-session");

const app = express();

// ---------- CONFIG ----------
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));
app.use(express.static(path.join(__dirname, "public")));
app.use(express.urlencoded({ extended: true }));

app.use(
  session({
    secret: "super-secret",
    resave: false,
    saveUninitialized: false,
  })
);

// ---------- DATA FILES ----------
const dataDir = path.join(__dirname, "data");
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir);

const usersFile = path.join(dataDir, "users.json");
const binsFile = path.join(dataDir, "bins.json");
const complaintsFile = path.join(dataDir, "complaints.json");

// Initialize files if missing
for (const f of [usersFile, binsFile, complaintsFile]) {
  if (!fs.existsSync(f)) fs.writeFileSync(f, "[]");
}

// ---------- HELPERS ----------
const readData = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return [];
  }
};
const writeData = (file, data) =>
  fs.writeFileSync(file, JSON.stringify(data, null, 2));

const popMsg = (req) => {
  const m = req.session.message;
  delete req.session.message;
  return m;
};

// 6-digit unique admin ID (never collides)
function generateAdminCode(users) {
  let code;
  do {
    code = String(Math.floor(100000 + Math.random() * 900000)); // "123456"
  } while (users.some((u) => u.adminId === code));
  return code;
}

// ---------- GOOGLE MAPS KEY ----------
const GOOGLE_MAPS_API_KEY = process.env.GOOGLE_MAPS_API_KEY || "REPLACE_WITH_YOUR_KEY";

// ---------- AUTH ----------
app.get("/", (req, res) => res.redirect("/login"));

app.get("/login", (req, res) => {
  res.render("login", { message: popMsg(req) });
});

app.post("/login", (req, res) => {
  let { email, password } = req.body;
  let users = readData(usersFile);

  // Seed default superadmin if empty
  if (users.length === 0) {
    const defaultSuper = {
      email: "sssuvarna2006@gmail.com",
      password: "super123",
      role: "superadmin",
    };
    users.push(defaultSuper);
    writeData(usersFile, users);
  }

  email = (email || "").trim().toLowerCase();
  password = (password || "").trim();

  const user = users.find(
    (u) => u.email.toLowerCase() === email && u.password === password
  );

  if (!user) {
    req.session.message = "Invalid credentials!";
    return res.redirect("/login");
  }

  // store session essentials
  req.session.user = {
    email: user.email,
    role: user.role,
  };
  if (user.role === "admin") {
    req.session.user.adminId = user.adminId || null;
    req.session.user.place = user.place || null;
  }

  switch (user.role) {
    case "superadmin":
      return res.redirect("/super-admin-dashboard");
    case "admin":
      return res.redirect("/admin-dashboard");
    case "collector":
      return res.redirect("/collector-dashboard");
    case "client":
      return res.redirect("/client-dashboard");
    default:
      req.session.message = "Role not recognized!";
      return res.redirect("/login");
  }
});

app.get("/logout", (req, res) => {
  req.session.destroy(() => res.redirect("/login"));
});

// ---------- SUPERADMIN ----------
app.get("/super-admin-dashboard", (req, res) => {
  if (!req.session.user || req.session.user.role !== "superadmin")
    return res.redirect("/login");

  const users = readData(usersFile);
  const admins = users.filter((u) => u.role === "admin");

  res.render("super-admin-dashboard", {
    user: req.session.user,
    users,
    admins,
    message: popMsg(req),
  });
});

// Create user (supports all roles; generates adminId+place for admins)
app.post("/create-user", (req, res) => {
  if (!req.session.user || req.session.user.role !== "superadmin")
    return res.redirect("/login");

  let { email, password, role, place } = req.body;
  const users = readData(usersFile);

  email = (email || "").trim().toLowerCase();
  password = (password || "").trim();
  role = (role || "").trim();

  if (!email || !password || !role) {
    req.session.message = "All fields (email, password, role) are required.";
    return res.redirect("/super-admin-dashboard");
  }

  if (users.some((u) => u.email.toLowerCase() === email)) {
    req.session.message = "User already exists!";
    return res.redirect("/super-admin-dashboard");
  }

  const newUser = { email, password, role };

  if (role === "admin") {
    if (!place) {
      req.session.message = "Place is required for Admin.";
      return res.redirect("/super-admin-dashboard");
    }
    newUser.place = place.trim();
    newUser.adminId = generateAdminCode(users); // 6-digit unique code
  } else {
    newUser.place = null;
    newUser.adminId = null;
  }

  users.push(newUser);
  writeData(usersFile, users);
  req.session.message =
    role === "admin"
      ? `Admin created with ID ${newUser.adminId} for place ${newUser.place}.`
      : "User created successfully.";
  res.redirect("/super-admin-dashboard");
});

app.post("/delete-user", (req, res) => {
  if (!req.session.user || req.session.user.role !== "superadmin")
    return res.redirect("/login");

  const { email } = req.body;
  const me = req.session.user.email;
  if (email === me) {
    req.session.message = "You cannot delete yourself.";
    return res.redirect("/super-admin-dashboard");
  }

  let users = readData(usersFile);
  users = users.filter((u) => u.email !== email);
  writeData(usersFile, users);

  req.session.message = "User deleted.";
  res.redirect("/super-admin-dashboard");
});

// Promote/change role; keep/remove adminId/place accordingly
app.post("/promote-user", (req, res) => {
  if (!req.session.user || req.session.user.role !== "superadmin")
    return res.redirect("/login");

  const { email, role, place } = req.body;
  const users = readData(usersFile);
  const idx = users.findIndex((u) => u.email === email);

  if (idx === -1) {
    req.session.message = "User not found.";
    return res.redirect("/super-admin-dashboard");
  }

  users[idx].role = role;

  if (role === "admin") {
    if (!users[idx].adminId) users[idx].adminId = generateAdminCode(users);
    users[idx].place = place || users[idx].place || "";
  } else {
    users[idx].adminId = null;
    users[idx].place = null;
  }

  writeData(usersFile, users);
  req.session.message = "User role updated.";
  res.redirect("/super-admin-dashboard");
});
// Register a new user (Optional if you allow signup)
app.post("/register", (req, res) => {
  const { email, password, role } = req.body;
  const users = readData(usersFile);

  // Check if user already exists
  if (users.find(u => u.email === email)) {
    req.session.message = "User already exists!";
    return res.redirect("/register"); // Or show error on same page
  }

  // Add user
  const newUser = { email, password, role };
  users.push(newUser);
  writeData(usersFile, users);

  req.session.message = "Registration successful! Please login.";
  res.redirect("/login");
});
app.get("/register", (req, res) => {
  res.render("register", { message: popMsg(req) });
});


// ---------- ADMIN ----------
app.get("/admin-dashboard", (req, res) => {
  if (!req.session.user || req.session.user.role !== "admin")
    return res.redirect("/login");

  const bins = readData(binsFile).filter(
    (b) => b.adminId === req.session.user.adminId
  );

  const complaints = readData(complaintsFile).filter(
    (c) => c.adminId === req.session.user.adminId
  );

  const collectors = readData(usersFile).filter((u) => u.role === "collector");

  res.render("admin-dashboard", {
    user: req.session.user,
    bins,
    complaints,
    collectors,
    message: popMsg(req),
    GOOGLE_MAPS_API_KEY,
  });
});

// Admin adds a bin
app.post("/add-bin", (req, res) => {
  if (!req.session.user || req.session.user.role !== "admin")
    return res.redirect("/login");

  const { binId, location, lat, lng, fillLevel } = req.body;

  if (!binId || !location || !lat || !lng) {
    req.session.message = "Please fill all bin fields.";
    return res.redirect("/admin-dashboard");
  }

  const bins = readData(binsFile);
  bins.push({
    id: Date.now(),
    binId,
    location,
    lat: parseFloat(lat),
    lng: parseFloat(lng),
    fillLevel: fillLevel ? parseInt(fillLevel, 10) : 0,
    status: "OK",
    assignedTo: null,
    adminId: req.session.user.adminId,
    place: req.session.user.place,
  });
  writeData(binsFile, bins);

  req.session.message = "Bin added.";
  res.redirect("/admin-dashboard");
});

// Assign collector to a bin
app.post("/assign-collector", (req, res) => {
  if (!req.session.user || req.session.user.role !== "admin")
    return res.redirect("/login");

  const { binId, collectorEmail } = req.body;
  const bins = readData(binsFile);
  const idx = bins.findIndex(
    (b) => String(b.id) === String(binId) && b.adminId === req.session.user.adminId
  );

  if (idx === -1) {
    req.session.message = "Bin not found.";
    return res.redirect("/admin-dashboard");
  }

  bins[idx].assignedTo = collectorEmail;
  writeData(binsFile, bins);
  req.session.message = "Collector assigned to bin.";
  res.redirect("/admin-dashboard");
});

// Update complaint status
app.post("/update-complaint", (req, res) => {
  if (!req.session.user || req.session.user.role !== "admin")
    return res.redirect("/login");

  const { id, status } = req.body;
  const complaints = readData(complaintsFile);
  const idx = complaints.findIndex((c) => String(c.id) === String(id));

  if (idx !== -1 && complaints[idx].adminId === req.session.user.adminId) {
    complaints[idx].status = status;
    writeData(complaintsFile, complaints);
    req.session.message = "Complaint updated.";
  }
  res.redirect("/admin-dashboard");
});

// ---------- CLIENT ----------
app.get("/client-dashboard", (req, res) => {
  if (!req.session.user || req.session.user.role !== "client")
    return res.redirect("/login");

  const users = readData(usersFile);
  const admins = users
    .filter((u) => u.role === "admin")
    .map((a) => ({ email: a.email, adminId: a.adminId, place: a.place }));

  const complaints = readData(complaintsFile).filter(
    (c) => c.client === req.session.user.email
  );

  const bins = readData(binsFile); // show all bins on client map

  res.render("client-dashboard", {
    user: req.session.user,
    message: popMsg(req),
    complaints,
    admins,
    bins,
    GOOGLE_MAPS_API_KEY,
  });
});

// Client submits complaint (now targets an admin by adminId)
app.post("/submit-complaint", (req, res) => {
  if (!req.session.user || req.session.user.role !== "client")
    return res.redirect("/login");

  const { complaint, adminId } = req.body;
  if (!complaint || !adminId) {
    req.session.message = "Please select an Admin and enter a complaint.";
    return res.redirect("/client-dashboard");
  }

  const complaints = readData(complaintsFile);
  complaints.push({
    id: Date.now(),
    client: req.session.user.email,
    adminId, // target admin code
    text: complaint,
    status: "Pending",
    createdAt: new Date().toISOString(),
  });
  writeData(complaintsFile, complaints);

  req.session.message = "Complaint submitted!";
  res.redirect("/client-dashboard");
});

// ---------- COLLECTOR ----------
app.get("/collector-dashboard", (req, res) => {
  if (!req.session.user || req.session.user.role !== "collector")
    return res.redirect("/login");

  const bins = readData(binsFile).filter(
    (b) => b.assignedTo === req.session.user.email
  );

  res.render("collector-dashboard", {
    user: req.session.user,
    bins,
    message: popMsg(req),
  });
});

// API for collector: optimized route (naive sort)
app.get("/api/collector-route", (req, res) => {
  if (!req.session.user || req.session.user.role !== "collector") {
    return res.status(403).json({ error: "Unauthorized" });
  }

  const bins = readData(binsFile).filter(
    (b) => b.assignedTo === req.session.user.email && (b.fillLevel || 0) >= 70
  );

  const coordinates = bins.map((b) => [b.lat, b.lng]);
  coordinates.sort((a, b) => a[0] - b[0] || a[1] - b[1]);

  res.json({ bins, route: coordinates.length ? coordinates : null });
});

// ---------- CHANGE PASSWORD (shared) ----------
app.post("/change-password", (req, res) => {
  if (!req.session.user) return res.redirect("/login");

  const { oldPassword, newPassword } = req.body;
  const users = readData(usersFile);
  const idx = users.findIndex((u) => u.email === req.session.user.email);

  if (idx === -1 || users[idx].password !== oldPassword) {
    req.session.message = "Old password incorrect.";
  } else {
    users[idx].password = newPassword;
    writeData(usersFile, users);
    req.session.message = "Password updated.";
  }

  const role = req.session.user.role;
  if (role === "superadmin") return res.redirect("/super-admin-dashboard");
  if (role === "admin") return res.redirect("/admin-dashboard");
  if (role === "collector") return res.redirect("/collector-dashboard");
  if (role === "client") return res.redirect("/client-dashboard");
  return res.redirect("/login");
});

// ---------- START ----------
const PORT = process.env.PORT || 3001;
app.listen(PORT, () =>
  console.log(`🚀 Server running at http://localhost:${PORT}`)
);
