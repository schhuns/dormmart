import User from "../models/User.js";
import Product from "../models/Product.js";
import Report from "../models/Report.js";
import AdminLog from "../models/AdminLog.js";
import SiteSetting from "../models/SiteSetting.js";

/**
 * ADMIN: Overview statistics (Section 10.1)
 * GET /api/admin/stats
 */
export const getAdminStats = async (req, res) => {
  try {
    const [
      totalUsers,
      totalListings,
      availableListings,
      pendingListings,
      soldListings,
      pendingReports,
      suspendedUsers,
      approvalSetting,
    ] = await Promise.all([
      User.countDocuments(),
      Product.countDocuments(),
      Product.countDocuments({ status: "Available" }),
      Product.countDocuments({ status: "Pending" }),
      Product.countDocuments({ status: "Sold" }),
      Report.countDocuments({ status: "Pending" }),
      User.countDocuments({ accountStatus: "SUSPENDED" }),
      SiteSetting.findOne({ key: "requireListingApproval" }),
    ]);

    res.json({
      totalUsers,
      totalListings,
      availableListings,
      pendingListings,
      soldListings,
      pendingReports,
      suspendedUsers,
      requireListingApproval: Boolean(approvalSetting?.value),
    });
  } catch (error) {
    console.error("Admin stats error:", error);
    res.status(500).json({ error: "Failed to fetch admin stats" });
  }
};

/**
 * ADMIN: User management
 * GET /api/admin/users
 */
const escapeRegex = (str = "") => str.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&");

export const getAdminUsers = async (req, res) => {
  try {
    const { search, status } = req.query;
    const query = {};

    if (status) query.accountStatus = status;
    if (search && search.trim()) {
      const safeSearch = escapeRegex(search.trim().slice(0, 100));
      query.$or = [
        { fullName: { $regex: safeSearch, $options: "i" } },
        { email: { $regex: safeSearch, $options: "i" } },
      ];
    }

    const users = await User.find(query).select("-passwordHash").sort({ createdAt: -1 }).limit(100).lean();

    // Attach product count per user for quick admin visibility
    const userIds = users.map((u) => u._id);
    const counts = await Product.aggregate([
      { $match: { sellerId: { $in: userIds } } },
      { $group: { _id: "$sellerId", count: { $sum: 1 } } },
    ]);
    const countMap = new Map(counts.map((c) => [c._id.toString(), c.count]));
    const usersWithCounts = users.map((u) => ({
      ...u,
      listingCount: countMap.get(u._id.toString()) || 0,
    }));

    res.json(usersWithCounts);
  } catch (error) {
    console.error("Admin users error:", error);
    res.status(500).json({ error: "Failed to fetch users" });
  }
};

/**
 * ADMIN: Suspend or reactivate user
 * PATCH /api/admin/users/:id/status
 */
export const toggleUserStatus = async (req, res) => {
  try {
    const { status } = req.body;
    if (!["ACTIVE", "SUSPENDED"].includes(status)) {
      return res.status(400).json({ error: "Status must be 'ACTIVE' or 'SUSPENDED'" });
    }

    const user = await User.findById(req.params.id).select("-passwordHash");
    if (!user) return res.status(404).json({ error: "User not found" });

    if (user._id.toString() === req.user._id.toString() && status === "SUSPENDED") {
      return res.status(400).json({ error: "You cannot suspend your own administrator account" });
    }

    user.accountStatus = status;
    await user.save();

    await AdminLog.create({
      adminId: req.user._id,
      action: status === "SUSPENDED" ? "SUSPEND_USER" : "REACTIVATE_USER",
      targetType: "USER",
      targetId: user._id,
      details: `${status} user: ${user.fullName} (${user.email})`,
    });

    res.json({ message: `User status changed to ${status}`, user });
  } catch (error) {
    console.error("Admin toggle status error:", error);
    res.status(500).json({ error: "Failed to update user status" });
  }
};

/**
 * ADMIN: List all published products across all users
 * GET /api/admin/products
 */
export const getAdminProducts = async (req, res) => {
  try {
    const { status, sellerId, search } = req.query;
    const query = {};

    if (status && status !== "ALL") {
      query.status = status;
    }
    if (sellerId) {
      query.sellerId = sellerId;
    }
    if (search && search.trim()) {
      const safeSearch = escapeRegex(search.trim().slice(0, 100));
      const matchingSellers = await User.find({
        $or: [
          { fullName: { $regex: safeSearch, $options: "i" } },
          { email: { $regex: safeSearch, $options: "i" } },
        ],
      }).select("_id");
      const sellerIds = matchingSellers.map((u) => u._id);

      query.$or = [
        { title: { $regex: safeSearch, $options: "i" } },
        { sellerId: { $in: sellerIds } },
      ];
    }

    const products = await Product.find(query)
      .populate("sellerId", "fullName email profileImage accountStatus")
      .populate("categoryId", "name")
      .sort({ createdAt: -1 })
      .limit(200);

    res.json(products);
  } catch (error) {
    console.error("Admin products error:", error);
    res.status(500).json({ error: "Failed to fetch products" });
  }
};

/**
 * ADMIN: Moderate / Remove product listing
 * PATCH /api/admin/products/:id/moderate
 */
export const moderateProduct = async (req, res) => {
  try {
    const { status, action } = req.body;
    const product = await Product.findById(req.params.id);
    if (!product) return res.status(404).json({ error: "Product not found" });

    if (action === "DELETE") {
      await Product.findByIdAndDelete(req.params.id);
      await AdminLog.create({
        adminId: req.user._id,
        action: "REMOVE_PRODUCT",
        targetType: "PRODUCT",
        targetId: product._id,
        details: `Deleted listing: ${product.title}`,
      });
      return res.json({ message: "Listing permanently removed by admin" });
    }

    if (status) {
      product.status = status;
      await product.save();
      await AdminLog.create({
        adminId: req.user._id,
        action: "MODERATE_PRODUCT_STATUS",
        targetType: "PRODUCT",
        targetId: product._id,
        details: `Set listing status to ${status}: ${product.title}`,
      });
    }

    res.json({ message: "Product moderation applied", product });
  } catch (error) {
    console.error("Admin moderate product error:", error);
    res.status(500).json({ error: "Failed to moderate listing" });
  }
};

/**
 * ADMIN: Get & Update marketplace moderation settings
 * GET /api/admin/settings & PATCH /api/admin/settings
 */
export const getAdminSettings = async (req, res) => {
  try {
    const approvalSetting = await SiteSetting.findOne({ key: "requireListingApproval" });
    res.json({
      requireListingApproval: Boolean(approvalSetting?.value),
    });
  } catch (error) {
    console.error("Get admin settings error:", error);
    res.status(500).json({ error: "Failed to fetch settings" });
  }
};

export const updateAdminSettings = async (req, res) => {
  try {
    const { requireListingApproval } = req.body;
    const updated = await SiteSetting.findOneAndUpdate(
      { key: "requireListingApproval" },
      {
        value: Boolean(requireListingApproval),
        updatedBy: req.user._id,
      },
      { upsert: true, new: true }
    );

    await AdminLog.create({
      adminId: req.user._id,
      action: "UPDATE_SETTINGS",
      targetType: "CATEGORY", // generic system config target
      targetId: req.user._id,
      details: `Set requireListingApproval to ${Boolean(requireListingApproval)}`,
    });

    res.json({
      requireListingApproval: Boolean(updated.value),
    });
  } catch (error) {
    console.error("Update admin settings error:", error);
    res.status(500).json({ error: "Failed to update settings" });
  }
};

/**
 * ADMIN: Report queue & resolution
 * GET /api/admin/reports
 */
export const getAdminReports = async (req, res) => {
  try {
    const { status } = req.query;
    const query = status ? { status } : {};

    const reports = await Report.find(query)
      .populate("reporterId", "fullName email")
      .populate("reportedUserId", "fullName email")
      .populate("productId", "title price status")
      .sort({ createdAt: -1 });

    res.json(reports);
  } catch (error) {
    console.error("Admin reports error:", error);
    res.status(500).json({ error: "Failed to fetch reports" });
  }
};

/**
 * ADMIN: Update report status
 * PATCH /api/admin/reports/:id
 */
export const updateReportStatus = async (req, res) => {
  try {
    const { status } = req.body;
    if (!["Pending", "Under Review", "Resolved", "Rejected"].includes(status)) {
      return res.status(400).json({ error: "Invalid report status" });
    }

    const report = await Report.findById(req.params.id);
    if (!report) return res.status(404).json({ error: "Report not found" });

    report.status = status;
    await report.save();

    await AdminLog.create({
      adminId: req.user._id,
      action: "PROCESS_REPORT",
      targetType: "REPORT",
      targetId: report._id,
      details: `Marked report as ${status}`,
    });

    res.json({ message: `Report marked as ${status}`, report });
  } catch (error) {
    console.error("Update report status error:", error);
    res.status(500).json({ error: "Failed to update report status" });
  }
};

/**
 * ADMIN: Audit logs
 * GET /api/admin/logs
 */
export const getAdminLogs = async (req, res) => {
  try {
    const logs = await AdminLog.find()
      .populate("adminId", "fullName email")
      .sort({ createdAt: -1 })
      .limit(100);

    res.json(logs);
  } catch (error) {
    console.error("Admin logs error:", error);
    res.status(500).json({ error: "Failed to fetch admin logs" });
  }
};
