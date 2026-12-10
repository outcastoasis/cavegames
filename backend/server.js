// backend/server.js

require("dotenv").config();

const express = require("express");
const cors = require("cors");
const connectDB = require("./config/db");
const userRoutes = require("./routes/userRoutes");
const authRoutes = require("./routes/auth");
const pollRoutes = require("./routes/pollRoutes");
const multer = require("multer");
const { operationMiddleware } = require("./services/appOperationService");
const { testModeMiddleware } = require("./utils/testMode");
const {
  startNotificationScheduler,
} = require("./services/notificationScheduler");

const app = express();
const PORT = process.env.PORT || 5000;

if (process.env.TRUST_PROXY_HOPS) {
  const trustProxyHops = Number(process.env.TRUST_PROXY_HOPS);
  if (!Number.isInteger(trustProxyHops) || trustProxyHops < 1) {
    throw new Error("TRUST_PROXY_HOPS must be a positive integer");
  }
  app.set("trust proxy", trustProxyHops);
}

// Middleware
app.use(
  cors({
    origin: process.env.CLIENT_ORIGIN,
    credentials: true, // <— WICHTIG!
    methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Test-Mode", "X-Backup-Ticket"],
    exposedHeaders: ["Content-Disposition", "X-Backup-Ticket"],
  })
);
app.use(express.json());
app.use(testModeMiddleware);
app.use("/api", operationMiddleware);

// MongoDB verbinden
connectDB().then(() => startNotificationScheduler());

// Test-Route
app.get("/api/test", (req, res) => {
  res.json({ message: "API läuft korrekt" });
});

app.get("/api/health", (req, res) => {
  res.json({ status: "ok" });
});

// Auth-Routen
app.use("/api/auth", authRoutes);

// Admin-Routen
app.use("/api/users", userRoutes);
app.use("/api/years", require("./routes/yearRoutes"));

//User Routen
app.use("/api/evenings", require("./routes/eveningRoutes"));
app.use("/api/polls", pollRoutes);
app.use("/api/notifications", require("./routes/notificationRoutes"));

app.use("/api/games", require("./routes/gameRoutes"));

app.use("/api/stats", require("./routes/statsRoutes"));

app.use("/api/test-mode", require("./routes/testModeRoutes"));
app.use("/api/backups", require("./routes/backupRoutes"));
app.use("/api/photo-cleanup", require("./routes/photoCleanupRoutes"));

app.use(require("./middleware/apiError"));
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    const isEveningPhotoUpload = req.originalUrl?.includes("/group-photo");
    const message =
      err.code === "LIMIT_FILE_SIZE"
        ? `Das Bild darf maximal ${isEveningPhotoUpload ? 10 : 8} MB gross sein.`
        : err.message;
    return res.status(400).json({ error: message });
  }
  if (
    err.message === "Only JPG/PNG are allowed" ||
    err.message === "Unsupported image type" ||
    err.message === "UNSUPPORTED_IMAGE_TYPE"
  ) {
    return res.status(400).json({
      error: "Unterstützt werden JPEG, PNG, WebP, HEIC/HEIF und AVIF.",
    });
  }
  next(err);
});

// Server starten
app.listen(PORT, () => {
  console.log(`Server läuft auf Port ${PORT}`);
});
