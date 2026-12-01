import "./config/env.js";
import express from "express";
import cors from "cors";
import path from "path";
import authRoutes from "./routes/auth.routes.js";
import productRoutes from "./routes/product.routes.js";
import categoryRoutes from "./routes/category.routes.js";
import favoriteRoutes from "./routes/favorite.routes.js";
import reportRoutes from "./routes/report.routes.js";
import adminRoutes from "./routes/admin.routes.js";
import { localUploadsDir } from "./config/cloudinary.js";
import { createRateLimiter } from "./middleware/rateLimit.js";

const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");

// Security headers
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  next();
});

// Restricted CORS origins
const allowedOrigins = [
  process.env.CLIENT_URL,
  "https://dormmart-230323.netlify.app",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
].filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin) || origin.endsWith("--dormmart-230323.netlify.app")) {
        return callback(null, true);
      }
      return callback(new Error("Not allowed by CORS"));
    },
    credentials: true,
  })
);
app.use(express.json({ limit: "1mb" }));

// Rate limiting
const apiLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 300 });
const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 25,
  message: "Too many authentication attempts. Please wait 15 minutes and try again.",
});
app.use("/api", apiLimiter);
app.use("/api/auth/login", authLimiter);
app.use("/api/auth/register", authLimiter);
app.use("/api/auth/google", authLimiter);
app.use("/api/auth/forgot-password", authLimiter);
app.use("/api/auth/reset-password", authLimiter);

// Serve local upload images if running locally without Cloudinary
app.use("/uploads", express.static(localUploadsDir));

// API Routes
app.use("/api/auth", authRoutes);
app.use("/api/products", productRoutes);
app.use("/api/categories", categoryRoutes);
app.use("/api/favorites", favoriteRoutes);
app.use("/api/reports", reportRoutes);
app.use("/api/admin", adminRoutes);

// Health check
app.get("/api/health", (req, res) => {
  res.json({
    status: "ok",
    service: "Dorm Mart API",
    mode: process.env.NODE_ENV || "development",
    timestamp: new Date().toISOString(),
  });
});

// Root Info
app.get("/", (req, res) => {
  res.json({
    name: "Dorm Mart API",
    concept: "Product Discovery and Listing Platform for Dormitory Communities",
    version: "2.0.0",
    docs: "/api/health",
  });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: "API route not found" });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error("Server Error:", err);
  if (err.message === "Not allowed by CORS") {
    return res.status(403).json({ error: "CORS origin not allowed" });
  }
  if (err.name === "MulterError" || err.message?.includes("Only image files")) {
    return res.status(400).json({ error: err.message });
  }
  const message =
    process.env.NODE_ENV === "production"
      ? "Internal server error"
      : err.message || "Internal server error";
  res.status(500).json({ error: message });
});

export default app;
