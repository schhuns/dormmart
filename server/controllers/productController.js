import Product from "../models/Product.js";
import User from "../models/User.js";
import Category from "../models/Category.js";
import SiteSetting from "../models/SiteSetting.js";
import { uploadImageToStorage } from "../config/cloudinary.js";

const escapeRegex = (str = "") => str.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&");

const isSafeImageUrl = (url) => {
  if (typeof url !== "string") return false;
  const trimmed = url.trim();
  return trimmed.startsWith("/uploads/") || trimmed.startsWith("https://") || trimmed.startsWith("http://");
};

/**
 * CREATE a product listing with multi-image upload
 * POST /api/products
 */
export const createProduct = async (req, res) => {
  try {
    const {
      title,
      description,
      price,
      categoryId,
      condition,
      pickupLocation,
    } = req.body;

    if (!title || !description || price === undefined || !categoryId || !condition) {
      return res.status(400).json({
        error: "Title, description, price, categoryId, and condition are required",
      });
    }

    const numPrice = Number(price);
    if (isNaN(numPrice) || numPrice < 0) {
      return res.status(400).json({ error: "Price must be a valid positive number or 0" });
    }

    const category = await Category.findById(categoryId);
    if (!category || !category.isActive) {
      return res.status(400).json({ error: "Invalid or inactive category" });
    }

    // Process uploaded images
    let imageUrls = [];

    // From file upload (multipart/form-data)
    if (req.files && req.files.length > 0) {
      for (const file of req.files) {
        const url = await uploadImageToStorage(file.buffer, file.originalname);
        imageUrls.push(url);
      }
    }

    // Also support JSON image URLs (validated for safe schemes)
    if (imageUrls.length === 0 && req.body.images) {
      const rawImages = Array.isArray(req.body.images) ? req.body.images : [req.body.images];
      imageUrls = rawImages.filter(isSafeImageUrl);
    }

    if (imageUrls.length === 0) {
      return res.status(400).json({ error: "At least one product image is required" });
    }

    imageUrls = imageUrls.slice(0, 2); // Limit to 2 images per product

    // Check if admin pre-approval is required for new listings
    const approvalSetting = await SiteSetting.findOne({ key: "requireListingApproval" });
    const requiresApproval = Boolean(approvalSetting?.value) && req.user.role !== "ADMIN";
    const initialStatus = requiresApproval ? "Pending" : "Available";

    const product = await Product.create({
      sellerId: req.user._id,
      categoryId,
      title: title.trim(),
      description: description.trim(),
      price: numPrice,
      condition,
      pickupLocation: pickupLocation ? pickupLocation.trim() : "",
      images: imageUrls,
      status: initialStatus,
    });

    await product.populate("categoryId", "name image");

    res.status(201).json({
      message: requiresApproval
        ? "Listing submitted for admin review"
        : "Listing published successfully",
      requiresApproval,
      product,
    });
  } catch (error) {
    console.error("Create product error:", error);
    res.status(500).json({ error: "Failed to create listing: " + error.message });
  }
};

/**
 * GET marketplace listings with search, category, condition, price & location filters
 * GET /api/products
 */
export const getProducts = async (req, res) => {
  try {
    const {
      search,
      category,
      condition,
      minPrice,
      maxPrice,
      location,
      status = "Available",
      sort = "newest",
      page = 1,
      limit = 24,
    } = req.query;

    const query = {};

    // Restrict public marketplace queries from accessing Pending/Hidden/Rejected listings
    const publicStatuses = ["Available", "Reserved", "Sold"];
    if (req.user?.role === "ADMIN") {
      if (status) query.status = status;
    } else {
      query.status = publicStatuses.includes(status) ? status : "Available";
    }

    // Category filter
    if (category) {
      query.categoryId = category;
    }

    // Condition filter
    if (condition) {
      query.condition = condition;
    }

    // Keyword search (title & description) - escaped to prevent ReDoS
    if (search && search.trim()) {
      const safeKeyword = escapeRegex(search.trim().slice(0, 100));
      query.$or = [
        { title: { $regex: safeKeyword, $options: "i" } },
        { description: { $regex: safeKeyword, $options: "i" } },
      ];
    }

    // Pickup location filter - escaped to prevent ReDoS
    if (location && location.trim()) {
      const safeLocation = escapeRegex(location.trim().slice(0, 100));
      query.pickupLocation = { $regex: safeLocation, $options: "i" };
    }

    // Price range filter
    const parsedMin = minPrice !== undefined && minPrice !== "" ? Number(minPrice) : null;
    const parsedMax = maxPrice !== undefined && maxPrice !== "" ? Number(maxPrice) : null;

    if (parsedMin !== null || parsedMax !== null) {
      query.price = {};
      if (parsedMin !== null && !isNaN(parsedMin)) query.price.$gte = parsedMin;
      if (parsedMax !== null && !isNaN(parsedMax)) query.price.$lte = parsedMax;
      if (Object.keys(query.price).length === 0) {
        delete query.price;
      }
    }

    // Sort order
    let sortOptions = { createdAt: -1 }; // newest
    if (sort === "price_asc") {
      sortOptions = { price: 1 };
    } else if (sort === "price_desc") {
      sortOptions = { price: -1 };
    }

    const safePage = Math.max(Number(page) || 1, 1);
    const safeLimit = Math.min(Math.max(Number(limit) || 24, 1), 100);
    const skip = (safePage - 1) * safeLimit;

    const [products, totalCount] = await Promise.all([
      Product.find(query)
        .populate("categoryId", "name image")
        .populate("sellerId", "fullName profileImage role createdAt")
        .sort(sortOptions)
        .skip(skip)
        .limit(safeLimit),
      Product.countDocuments(query),
    ]);

    res.json({
      products,
      total: totalCount,
      totalCount,
      pagination: {
        totalCount,
        totalPages: Math.ceil(totalCount / safeLimit),
        currentPage: safePage,
        limit: safeLimit,
      },
    });
  } catch (error) {
    console.error("Get products error:", error);
    res.status(500).json({ error: "Failed to fetch marketplace listings" });
  }
};

/**
 * GET product details by ID (never leaks private seller contacts or email)
 * GET /api/products/:id
 */
export const getProductById = async (req, res) => {
  try {
    const product = await Product.findById(req.params.id)
      .populate("categoryId", "name image")
      .populate("sellerId", "fullName profileImage createdAt");

    const restrictedStatuses = ["Pending", "Hidden", "Rejected"];
    if (
      !product ||
      (restrictedStatuses.includes(product.status) &&
        (!req.user ||
          (req.user._id.toString() !== product.sellerId._id.toString() &&
            req.user.role !== "ADMIN")))
    ) {
      return res.status(404).json({ error: "Product not found" });
    }

    res.json(product);
  } catch (error) {
    console.error("Get product by ID error:", error);
    res.status(500).json({ error: "Failed to fetch product details" });
  }
};

/**
 * CONTACT SELLER (Section 5.5)
 * Only reveals seller's external contact channels when intentionally selected
 * GET /api/products/:id/contact
 */
export const getSellerContacts = async (req, res) => {
  try {
    const product = await Product.findById(req.params.id).populate("sellerId");
    if (!product || ["Pending", "Hidden", "Rejected"].includes(product.status)) {
      return res.status(404).json({ error: "Product not found" });
    }

    const seller = product.sellerId;
    if (!seller || seller.accountStatus === "SUSPENDED") {
      return res.status(404).json({ error: "Seller is no longer active" });
    }

    // Format external links properly
    const rawContacts = seller.contacts || {};
    const formattedContacts = [];

    if (rawContacts.zalo) {
      formattedContacts.push({
        platform: "Zalo",
        value: rawContacts.zalo,
        link: `https://zalo.me/${rawContacts.zalo.replace(/\s+/g, "")}`,
      });
    }

    if (rawContacts.telegram) {
      const cleanTg = rawContacts.telegram.replace("@", "").trim();
      formattedContacts.push({
        platform: "Telegram",
        value: `@${cleanTg}`,
        link: `https://t.me/${cleanTg}`,
      });
    }

    if (rawContacts.messenger) {
      const link = rawContacts.messenger.startsWith("http")
        ? rawContacts.messenger
        : `https://m.me/${rawContacts.messenger}`;
      formattedContacts.push({
        platform: "Messenger",
        value: "Chat on Messenger",
        link,
      });
    }

    if (rawContacts.phone) {
      formattedContacts.push({
        platform: "Phone / SMS",
        value: rawContacts.phone,
        link: `tel:${rawContacts.phone.replace(/\s+/g, "")}`,
      });
    }

    res.json({
      sellerName: seller.fullName,
      sellerAvatar: seller.profileImage,
      productTitle: product.title,
      productPrice: product.price,
      pickupLocation: product.pickupLocation,
      contacts: formattedContacts,
    });
  } catch (error) {
    console.error("Contact seller error:", error);
    res.status(500).json({ error: "Failed to load seller contact information" });
  }
};

/**
 * GET current user's own listings
 * GET /api/products/user/me
 */
export const getMyListings = async (req, res) => {
  try {
    const products = await Product.find({ sellerId: req.user._id })
      .populate("categoryId", "name")
      .sort({ createdAt: -1 });

    res.json(products);
  } catch (error) {
    console.error("Get my listings error:", error);
    res.status(500).json({ error: "Failed to fetch your listings" });
  }
};

/**
 * UPDATE product details
 * PATCH /api/products/:id
 */
export const updateProduct = async (req, res) => {
  try {
    const product = await Product.findById(req.params.id);
    if (!product) {
      return res.status(404).json({ error: "Product not found" });
    }

    // Ownership check: seller or admin
    if (product.sellerId.toString() !== req.user._id.toString() && req.user.role !== "ADMIN") {
      return res.status(403).json({ error: "Not authorized to edit this listing" });
    }

    const { title, description, price, categoryId, condition, pickupLocation } = req.body;

    if (title !== undefined) product.title = title.trim();
    if (description !== undefined) product.description = description.trim();
    if (price !== undefined) {
      const numPrice = Number(price);
      if (isNaN(numPrice) || numPrice < 0) {
        return res.status(400).json({ error: "Price must be a valid positive number or 0" });
      }
      product.price = numPrice;
    }
    if (categoryId !== undefined) product.categoryId = categoryId;
    if (condition !== undefined) product.condition = condition;
    if (pickupLocation !== undefined) product.pickupLocation = pickupLocation.trim();

    // Process retained images and newly uploaded images
    let updatedImages = [];
    if (req.body.existingImages) {
      try {
        const parsed = typeof req.body.existingImages === "string"
          ? JSON.parse(req.body.existingImages)
          : req.body.existingImages;
        if (Array.isArray(parsed)) {
          updatedImages = parsed.filter(isSafeImageUrl);
        } else if (typeof parsed === "string" && isSafeImageUrl(parsed)) {
          updatedImages = [parsed];
        }
      } catch (e) {
        if (typeof req.body.existingImages === "string" && isSafeImageUrl(req.body.existingImages)) {
          updatedImages = [req.body.existingImages.trim()];
        }
      }
    } else if (!req.files || req.files.length === 0) {
      // If neither existingImages nor new files provided, keep existing images
      updatedImages = product.images;
    }

    if (req.files && req.files.length > 0) {
      for (const file of req.files) {
        const url = await uploadImageToStorage(file.buffer, file.originalname);
        updatedImages.push(url);
      }
    }

    if (updatedImages.length > 0) {
      product.images = updatedImages.slice(0, 2); // Max 2 images
    }

    await product.save();
    await product.populate("categoryId", "name image");

    res.json({
      message: "Listing updated successfully",
      product,
    });
  } catch (error) {
    console.error("Update product error:", error);
    res.status(500).json({ error: "Failed to update listing" });
  }
};

/**
 * CHANGE listing status (Available, Reserved, Sold, Hidden)
 * PATCH /api/products/:id/status
 */
export const updateProductStatus = async (req, res) => {
  try {
    const { status } = req.body;
    const validStatuses = ["Available", "Reserved", "Sold", "Hidden"];

    if (!validStatuses.includes(status)) {
      return res.status(400).json({
        error: `Status must be one of: ${validStatuses.join(", ")}`,
      });
    }

    const product = await Product.findById(req.params.id);
    if (!product) {
      return res.status(404).json({ error: "Product not found" });
    }

    if (product.sellerId.toString() !== req.user._id.toString() && req.user.role !== "ADMIN") {
      return res.status(403).json({ error: "Not authorized to change this listing's status" });
    }

    // Prevent regular sellers from bypassing admin approval or rejection
    if (req.user.role !== "ADMIN" && ["Pending", "Rejected"].includes(product.status)) {
      return res.status(403).json({
        error: "This listing is awaiting or rejected by admin moderation and cannot be activated by the seller.",
      });
    }

    product.status = status;
    await product.save();

    res.json({
      message: `Product status changed to ${status}`,
      product,
    });
  } catch (error) {
    console.error("Update product status error:", error);
    res.status(500).json({ error: "Failed to update product status" });
  }
};

/**
 * DELETE product listing
 * DELETE /api/products/:id
 */
export const deleteProduct = async (req, res) => {
  try {
    const product = await Product.findById(req.params.id);
    if (!product) {
      return res.status(404).json({ error: "Product not found" });
    }

    if (product.sellerId.toString() !== req.user._id.toString() && req.user.role !== "ADMIN") {
      return res.status(403).json({ error: "Not authorized to delete this listing" });
    }

    await Product.findByIdAndDelete(req.params.id);

    res.json({ message: "Listing deleted successfully" });
  } catch (error) {
    console.error("Delete product error:", error);
    res.status(500).json({ error: "Failed to delete listing" });
  }
};
