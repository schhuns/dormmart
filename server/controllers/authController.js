import "../config/env.js";
import crypto from "crypto";
import { OAuth2Client } from "google-auth-library";
import bcrypt from "bcryptjs";
import User from "../models/User.js";
import { generateToken } from "../middleware/auth.js";
import { sendPasswordResetEmail } from "../utils/mailer.js";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const formatUserResponse = (user) => ({
  _id: user._id,
  fullName: user.fullName,
  email: user.email,
  profileImage: user.profileImage,
  contacts: user.contacts,
  role: user.role,
  hasPassword: Boolean(user.passwordHash),
  createdAt: user.createdAt,
});

const hashResetCode = (code) =>
  crypto.createHash("sha256").update(String(code)).digest("hex");

/**
 * Helper to generate a unique full name / display name across all accounts
 */
export const generateUniqueFullName = async (baseName, excludeUserId = null) => {
  let cleanBase = (baseName || "Dorm Mart User").trim().replace(/\s+/g, " ");
  if (!cleanBase) cleanBase = "Dorm Mart User";

  const escapeRegex = (str) => str.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&");

  const baseQuery = {
    fullName: { $regex: new RegExp(`^${escapeRegex(cleanBase)}$`, "i") },
  };
  if (excludeUserId) {
    baseQuery._id = { $ne: excludeUserId };
  }

  const existing = await User.findOne(baseQuery);
  if (!existing) {
    return cleanBase;
  }

  let suffix = 1;
  while (true) {
    const candidate = `${cleanBase}_${suffix}`;
    const candQuery = {
      fullName: { $regex: new RegExp(`^${escapeRegex(candidate)}$`, "i") },
    };
    if (excludeUserId) {
      candQuery._id = { $ne: excludeUserId };
    }
    const found = await User.findOne(candQuery);
    if (!found) {
      return candidate;
    }
    suffix++;
  }
};

/**
 * EMAIL REGISTER: Create new account with email & password
 * POST /api/auth/register
 */
export const emailRegister = async (req, res) => {
  try {
    const { fullName, email, password } = req.body;

    if (!fullName || !email || !password) {
      return res.status(400).json({ error: "Full name, email, and password are required" });
    }

    const cleanEmail = email.toLowerCase().trim();
    const cleanName = fullName.trim().replace(/\s+/g, " ");

    if (!EMAIL_REGEX.test(cleanEmail)) {
      return res.status(400).json({ error: "Please enter a valid email address" });
    }

    if (password.length < 6) {
      return res.status(400).json({ error: "Password must be at least 6 characters long" });
    }

    const existingUser = await User.findOne({ email: cleanEmail });
    if (existingUser) {
      return res.status(409).json({ error: "An account with this email already exists" });
    }

    const escapeRegex = (str) => str.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&");
    const existingName = await User.findOne({
      fullName: { $regex: new RegExp(`^${escapeRegex(cleanName)}$`, "i") },
    });
    if (existingName) {
      return res.status(409).json({ error: "This display name is already taken. Please choose a different name." });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const user = await User.create({
      fullName: cleanName,
      email: cleanEmail,
      passwordHash,
      role: "USER",
      accountStatus: "ACTIVE",
    });

    const token = generateToken(user);

    res.status(201).json({
      message: "Account created successfully",
      token,
      user: formatUserResponse(user),
    });
  } catch (error) {
    console.error("Register error:", error);
    res.status(500).json({ error: "Registration failed: " + error.message });
  }
};

/**
 * EMAIL LOGIN: Authenticate with email & password
 * POST /api/auth/login
 */
export const emailLogin = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: "Email and password are required" });
    }

    const cleanEmail = email.toLowerCase().trim();
    const user = await User.findOne({ email: cleanEmail });

    if (!user) {
      return res.status(401).json({ error: "Invalid email or password" });
    }

    if (!user.passwordHash) {
      return res.status(400).json({
        error: "This account uses Google Sign-In and has no password yet. Sign in with Google or use Forgot Password to set one.",
      });
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      return res.status(401).json({ error: "Invalid email or password" });
    }

    if (user.accountStatus === "SUSPENDED") {
      return res.status(403).json({ error: "Your account has been suspended. Please contact administrator." });
    }

    const token = generateToken(user);

    res.json({
      message: "Signed in successfully",
      token,
      user: formatUserResponse(user),
    });
  } catch (error) {
    console.error("Login error:", error);
    res.status(500).json({ error: "Login failed: " + error.message });
  }
};

/**
 * GOOGLE SIGN-IN: Primary 1-click authentication (Section 4.1)
 * POST /api/auth/google
 */
export const googleSignIn = async (req, res) => {
  try {
    const { idToken } = req.body;

    if (!idToken) {
      return res.status(400).json({ error: "Google ID token is required" });
    }

    let payload;

    const googleClientId = process.env.GOOGLE_CLIENT_ID;

    if (googleClientId) {
      const client = new OAuth2Client(googleClientId);
      const ticket = await client.verifyIdToken({
        idToken,
        audience: googleClientId,
      });
      payload = ticket.getPayload();
    } else {
      console.warn("⚠️ GOOGLE_CLIENT_ID not configured in .env.");
      return res.status(400).json({
        error: "Google Client ID is not configured on the server. Please add GOOGLE_CLIENT_ID to server/.env",
      });
    }

    const { sub: googleId, email, name, picture } = payload;

    if (!googleId || !email) {
      return res.status(400).json({ error: "Invalid Google credentials payload" });
    }

    let user = await User.findOne({ googleId });

    if (!user) {
      user = await User.findOne({ email: email.toLowerCase() });
      if (user) {
        user.googleId = googleId;
        if (!user.profileImage && picture) user.profileImage = picture;
        await user.save();
      } else {
        // First-time user: Automatic account creation with guaranteed unique display name
        const uniqueFullName = await generateUniqueFullName(name || "Dorm Mart User");
        user = await User.create({
          googleId,
          email: email.toLowerCase(),
          fullName: uniqueFullName,
          profileImage: picture || "",
          role: "USER",
          accountStatus: "ACTIVE",
        });
      }
    }

    if (user.accountStatus === "SUSPENDED") {
      return res.status(403).json({ error: "Your account is suspended. Please contact administrator." });
    }

    const token = generateToken(user);

    res.json({
      message: "Google sign-in successful",
      token,
      user: formatUserResponse(user),
    });
  } catch (error) {
    console.error("Google Auth Error:", error);
    res.status(401).json({ error: "Google authentication failed: " + error.message });
  }
};

/**
 * Get current authenticated user profile
 * GET /api/auth/me
 */
export const getMe = async (req, res) => {
  res.json(formatUserResponse(req.user));
};

/**
 * Update private profile and external contact handles
 * PATCH /api/auth/profile
 */
export const updateProfile = async (req, res) => {
  try {
    const { fullName, profileImage, contacts } = req.body;

    if (fullName !== undefined) {
      const cleanName = fullName.trim().replace(/\s+/g, " ");
      if (!cleanName) {
        return res.status(400).json({ error: "Display name cannot be empty" });
      }

      const escapeRegex = (str) => str.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&");
      const existingName = await User.findOne({
        _id: { $ne: req.user._id },
        fullName: { $regex: new RegExp(`^${escapeRegex(cleanName)}$`, "i") },
      });
      if (existingName) {
        return res.status(409).json({ error: "This display name is already taken. Please choose another name." });
      }

      req.user.fullName = cleanName;
    }

    if (profileImage !== undefined) req.user.profileImage = profileImage;

    if (contacts && typeof contacts === "object") {
      req.user.contacts = {
        zalo: contacts.zalo ? contacts.zalo.trim() : "",
        telegram: contacts.telegram ? contacts.telegram.trim() : "",
        messenger: contacts.messenger ? contacts.messenger.trim() : "",
        phone: contacts.phone ? contacts.phone.trim() : "",
      };
    }

    await req.user.save();

    res.json({
      message: "Profile updated successfully",
      user: formatUserResponse(req.user),
    });
  } catch (error) {
    console.error("Update profile error:", error);
    res.status(500).json({ error: "Failed to update profile" });
  }
};

/**
 * CHANGE PASSWORD (or set password for Google-only accounts)
 * PATCH /api/auth/change-password
 */
export const changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({ error: "New password must be at least 6 characters long" });
    }

    // If user already has a password, verify currentPassword first
    if (req.user.passwordHash) {
      if (!currentPassword) {
        return res.status(400).json({ error: "Current password is required" });
      }
      const isMatch = await bcrypt.compare(currentPassword, req.user.passwordHash);
      if (!isMatch) {
        return res.status(401).json({ error: "Current password is incorrect" });
      }
    }

    req.user.passwordHash = await bcrypt.hash(newPassword, 10);
    req.user.resetCodeHash = "";
    req.user.resetCodeExpires = null;
    req.user.resetAttempts = 0;
    await req.user.save();

    res.json({
      message: "Password updated successfully",
      user: formatUserResponse(req.user),
    });
  } catch (error) {
    console.error("Change password error:", error);
    res.status(500).json({ error: "Failed to update password" });
  }
};

/**
 * FORGOT PASSWORD: Send 6-digit OTP to user's email (works for both Email & Google accounts)
 * POST /api/auth/forgot-password
 */
export const forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;
    if (!email || !EMAIL_REGEX.test(email.toLowerCase().trim())) {
      return res.status(400).json({ error: "Please enter a valid email address" });
    }

    const cleanEmail = email.toLowerCase().trim();
    const user = await User.findOne({ email: cleanEmail });

    // Always return generic success message to prevent email enumeration
    if (!user || user.accountStatus === "SUSPENDED") {
      return res.json({
        message: "If an account exists for that email, a 6-digit reset code has been sent.",
      });
    }

    const code = String(crypto.randomInt(100000, 1000000));
    user.resetCodeHash = hashResetCode(code);
    user.resetCodeExpires = new Date(Date.now() + 15 * 60 * 1000);
    user.resetAttempts = 0;
    await user.save();

    try {
      const mailResult = await sendPasswordResetEmail(user.email, user.fullName, code);
      if (!mailResult.sent && mailResult.configured === false) {
        return res.status(503).json({
          error: "Password reset email service is not configured yet. Please contact the administrator or sign in with Google.",
        });
      }
    } catch (mailErr) {
      console.error("Password reset email delivery failed:", mailErr.message);
      user.resetCodeHash = "";
      user.resetCodeExpires = null;
      await user.save();
      return res.status(502).json({
        error: "Unable to send reset email right now (email server unreachable). Please try again or sign in with Google.",
      });
    }

    res.json({
      message: "If an account exists for that email, a 6-digit reset code has been sent.",
    });
  } catch (error) {
    console.error("Forgot password error:", error);
    res.status(500).json({ error: "Failed to process password reset request" });
  }
};

/**
 * RESET PASSWORD: Verify 6-digit OTP and set a new password
 * POST /api/auth/reset-password
 */
export const resetPassword = async (req, res) => {
  try {
    const { email, code, newPassword } = req.body;

    if (!email || !code || !newPassword) {
      return res.status(400).json({ error: "Email, reset code, and new password are required" });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({ error: "New password must be at least 6 characters long" });
    }

    const cleanEmail = email.toLowerCase().trim();
    const cleanCode = String(code).trim();
    if (!/^\d{6}$/.test(cleanCode)) {
      return res.status(400).json({ error: "Invalid 6-digit reset code" });
    }

    const user = await User.findOne({ email: cleanEmail });
    if (
      !user ||
      !user.resetCodeHash ||
      !user.resetCodeExpires ||
      user.resetCodeExpires.getTime() < Date.now()
    ) {
      return res.status(400).json({ error: "Reset code is invalid or has expired. Please request a new one." });
    }

    if (user.resetAttempts >= 5) {
      user.resetCodeHash = "";
      user.resetCodeExpires = null;
      await user.save();
      return res.status(429).json({ error: "Too many incorrect attempts. Please request a new reset code." });
    }

    const expectedBuf = Buffer.from(user.resetCodeHash, "hex");
    const actualBuf = Buffer.from(hashResetCode(cleanCode), "hex");
    const isCodeValid =
      expectedBuf.length === actualBuf.length &&
      crypto.timingSafeEqual(expectedBuf, actualBuf);

    if (!isCodeValid) {
      user.resetAttempts += 1;
      if (user.resetAttempts >= 5) {
        user.resetCodeHash = "";
        user.resetCodeExpires = null;
      }
      await user.save();
      return res.status(400).json({ error: "Incorrect reset code. Please try again." });
    }

    user.passwordHash = await bcrypt.hash(newPassword, 10);
    user.resetCodeHash = "";
    user.resetCodeExpires = null;
    user.resetAttempts = 0;
    await user.save();

    res.json({
      message: "Password reset successful. You can now sign in with your new password.",
    });
  } catch (error) {
    console.error("Reset password error:", error);
    res.status(500).json({ error: "Failed to reset password" });
  }
};
