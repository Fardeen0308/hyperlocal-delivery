require("dotenv").config();
const { Resend } = require("resend");
const crypto = require("crypto");
const sendNotification = require("./notificationService");
const bcrypt = require("bcrypt");
const razorpay = require("./razorpay");
const cloudinary = require("cloudinary").v2;
const multer = require("multer");
const fs = require("fs");
const nodemailer = require("nodemailer");
const express = require("express");
const jwt = require("jsonwebtoken");
const { authenticateToken, requireRole } = require("./authMiddleware");
const JWT_SECRET = process.env.JWT_SECRET;
const cors = require("cors");
const { createClient } = require("@supabase/supabase-js");

const app = express();
const resend = new Resend(process.env.RESEND_API_KEY);

app.get("/test-email", async (req, res) => {
    try {
        const { data, error } = await resend.emails.send({
            from: "HyperLocal <onboarding@resend.dev>",
            to: process.env.EMAIL_USER,
            subject: "HyperLocal Email Test",
            text: "Your HyperLocal email setup is working!"
        });

        if (error) {
            console.error("Resend email error:", error);
            return res.status(500).send("Email sending failed. Check backend logs.");
        }

        console.log("Test email accepted by Resend:", data?.id);
        return res.send("Email accepted by Resend successfully!");
    } catch (error) {
        console.error("Resend test failed:", error.message);
        return res.status(500).send("Email test failed. Check backend logs.");
    }
});
app.use(cors());
app.use(express.json());

const supabase = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
);

cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET
});

const upload = multer({
    dest: "uploads/",
    limits: {
        fileSize: 5 * 1024 * 1024 // Maximum 5 MB
    },
    fileFilter: (req, file, cb) => {
        const allowedTypes = [
            "image/jpeg",
            "image/png",
            "image/webp"
        ];

        if (allowedTypes.includes(file.mimetype)) {
            cb(null, true);
        } else {
            cb(new Error("Only JPG, PNG, and WebP images are allowed"));
        }
    }
});

app.get("/", (req, res) => {
    res.send("HyperLocal Backend Running with Supabase 🚀");
});

app.post(
    "/products",
    authenticateToken,
    requireRole("admin", "store_owner"),
    async (req, res) => {
        try {
            const name = String(req.body.name || "").trim();
            const image = String(req.body.image || "").trim();
            const images = Array.isArray(req.body.images)
    ? req.body.images
    : [];

if (images.length > 5) {
    return res.status(400).json({
        message: "Maximum 5 product images allowed"
    });
}

if (images.some(url =>
    typeof url !== "string" || !url.startsWith("https://")
)) {
    return res.status(400).json({
        message: "Invalid product image URL"
    });
}

const finalImages = images.length > 0 ? images : [image];
const mainImage = finalImages[0];
            const category = String(req.body.category || "").trim();
            const price = Number(req.body.price);
            const stock =
                req.body.stock === undefined || req.body.stock === ""
                    ? 10
                    : Number(req.body.stock);
                    const is_returnable = req.body.is_returnable === true;

            if (!name || name.length > 150) {
                return res.status(400).json({
                    message: "Product name is required (maximum 150 characters)"
                });
            }

            if (!mainImage || !mainImage.startsWith("https://")) {
                return res.status(400).json({
                    message: "A valid HTTPS product image URL is required"
                });
            }

            if (!category || category.length > 100) {
                return res.status(400).json({
                    message: "Product category is required (maximum 100 characters)"
                });
            }

            if (!Number.isFinite(price) || price <= 0) {
                return res.status(400).json({
                    message: "Price must be greater than zero"
                });
            }

            if (!Number.isInteger(stock) || stock < 0) {
                return res.status(400).json({
                    message: "Stock must be a non-negative whole number"
                });
            }

            // Find the store belonging to the authenticated user
            const { data: store, error: storeError } = await supabase
                .from("stores")
                .select("id")
                .eq("owner_id", req.user.id)
                .maybeSingle();

            if (storeError) {
                console.error("Store lookup failed:", storeError.message);
                return res.status(500).json({
                    message: "Unable to find your store"
                });
            }

            if (!store) {
                return res.status(404).json({
                    message: "No store is assigned to this account"
                });
            }

            const { data, error } = await supabase
                .from("products")
                .insert([{
                    name,
                    price,
                    image: mainImage,
                    images: finalImages,
                    category,
                    stock,
                    sold: 0,
                    store_id: store.id,
                    is_returnable
                }])
                .select();

            if (error) {
                console.error("Product insert failed:", error.message);
                return res.status(500).json({
                    message: "Unable to add product"
                });
            }

            return res.status(201).json({
                message: "Product Added Successfully",
                product: data
            });

        } catch (error) {
            console.error("Add product error:", error.message);
            return res.status(500).json({
                message: "Server error while adding product"
            });
        }
    }
);

app.get("/products", async (req, res) => {
    try {
        const { data, error } = await supabase
            .from("products")
            .select(`
                id,
                name,
                price,
                image,
                images,
                category,
                stock,
                sold,
                store_id,
                is_returnable,
                stores (
                    store_name
                )
            `);

        if (error) {
            console.error(
                "Products fetch failed:",
                error.message
            );

            return res.status(500).json({
                message: "Unable to load products"
            });
        }

        const products = (data || []).map(product => ({
            ...product,
            reviews: product.reviews ?? [],
            store_name:
                product.stores?.store_name || "Local Store"
        }));

        return res.json(products);

    } catch (error) {
        console.error(
            "Products route error:",
            error.message
        );

        return res.status(500).json({
            message: "Server error while loading products"
        });
    }
});
// GET SINGLE PRODUCT BY ID
app.get("/products/:id", async (req, res) => {
    try {
        const { data, error } = await supabase
            .from("products")
            .select(`
                id,
                name,
                price,
                image,
                images,
                category,
                stock,
                sold,
                store_id,
                is_returnable,
                stores (
                    store_name
                )
            `)
            .eq("id", req.params.id)
            .single();

        if (error || !data) {
            return res.status(404).json({
                message: "Product not found"
            });
        }

        const product = {
            ...data,
            reviews: data.reviews ?? [],
            store_name:
                data.stores?.store_name || "Local Store"
        };

        return res.json(product);

    } catch (error) {
        console.error(
            "Single product fetch error:",
            error.message
        );

        return res.status(500).json({
            message: "Unable to load product"
        });
    }
});

app.delete(
    "/products/:id",
    authenticateToken,
    requireRole("admin", "store_owner"),
    async (req, res) => {
        try {
            // Find the store belonging to the logged-in account
            const { data: store, error: storeError } = await supabase
                .from("stores")
                .select("id")
                .eq("owner_id", req.user.id)
                .maybeSingle();

            if (storeError) {
                console.error("Store lookup failed:", storeError.message);
                return res.status(500).json({
                    message: "Unable to verify store ownership"
                });
            }

            if (!store) {
                return res.status(404).json({
                    message: "No store is assigned to this account"
                });
            }

            // Delete only a product belonging to this store
            const { data, error } = await supabase
                .from("products")
                .delete()
                .eq("id", req.params.id)
                .eq("store_id", store.id)
                .select("id");

            if (error) {
                console.error("Product deletion failed:", error.message);
                return res.status(500).json({
                    message: "Unable to delete product"
                });
            }

            if (!data || data.length === 0) {
                return res.status(404).json({
                    message: "Product not found in your store"
                });
            }

            return res.json({
                message: "Product Deleted Successfully"
            });

        } catch (error) {
            console.error("Product deletion error:", error.message);
            return res.status(500).json({
                message: "Server error while deleting product"
            });
        }
    }
);

app.put(
    "/products/:id",
    authenticateToken,
    requireRole("admin", "store_owner"),
    async (req, res) => {
        try {
            const updates = {};

            // Validate and collect only the fields supplied
            if (req.body.name !== undefined) {
                const name = String(req.body.name).trim();

                if (!name || name.length > 150) {
                    return res.status(400).json({
                        message: "Product name is required (maximum 150 characters)"
                    });
                }

                updates.name = name;
            }

            if (req.body.category !== undefined) {
                const category = String(req.body.category).trim();

                if (!category || category.length > 100) {
                    return res.status(400).json({
                        message: "Product category is required (maximum 100 characters)"
                    });
                }

                updates.category = category;
            }

            if (req.body.price !== undefined) {
                const price = Number(req.body.price);

                if (!Number.isFinite(price) || price <= 0) {
                    return res.status(400).json({
                        message: "Price must be greater than zero"
                    });
                }

                updates.price = price;
            }

            if (req.body.stock !== undefined) {
                const stock = Number(req.body.stock);

                if (!Number.isInteger(stock) || stock < 0) {
                    return res.status(400).json({
                        message: "Stock must be a non-negative whole number"
                    });
                }

                updates.stock = stock;
            }

            if (req.body.is_returnable !== undefined) {
                if (typeof req.body.is_returnable !== "boolean") {
                    return res.status(400).json({
                        message: "Return eligibility must be true or false"
                    });
                }

                updates.is_returnable = req.body.is_returnable;
            }

            if (Object.keys(updates).length === 0) {
                return res.status(400).json({
                    message: "No valid product changes provided"
                });
            }

            let query = supabase
                .from("products")
                .update(updates)
                .eq("id", req.params.id);

            // Store owners can update only their own products.
            // Admins can update products across all stores.
            if (req.user.role === "store_owner") {
                const { data: store, error: storeError } =
                    await supabase
                        .from("stores")
                        .select("id")
                        .eq("owner_id", req.user.id)
                        .maybeSingle();

                if (storeError) {
                    console.error(
                        "Store lookup failed:",
                        storeError.message
                    );

                    return res.status(500).json({
                        message: "Unable to verify store ownership"
                    });
                }

                if (!store) {
                    return res.status(404).json({
                        message: "No store is assigned to this account"
                    });
                }

                query = query.eq("store_id", store.id);
            }

            const { data, error } = await query.select("id");

            if (error) {
                console.error("Product update failed:", error.message);

                return res.status(500).json({
                    message: "Unable to update product"
                });
            }

            if (!data || data.length === 0) {
                return res.status(404).json({
                    message: "Product not found or access denied"
                });
            }

            return res.json({
                message: "Product Updated Successfully"
            });

        } catch (error) {
            console.error("Product update error:", error.message);

            return res.status(500).json({
                message: "Server error while updating product"
            });
        }
    }
);
app.post(
    "/upload",
    authenticateToken,
    requireRole("admin", "store_owner"),
    upload.single("image"),
    async (req, res) => {
        let uploadedFilePath = req.file?.path;

        try {
            if (!req.file) {
                return res.status(400).json({
                    message: "Please select an image to upload"
                });
            }

            // Allow only image files
            if (!req.file.mimetype.startsWith("image/")) {
                return res.status(400).json({
                    message: "Only image files are allowed"
                });
            }

            const result = await cloudinary.uploader.upload(
                req.file.path,
                {
                    resource_type: "image"
                }
            );

            return res.json({
                message: "Image Uploaded",
                imageUrl: result.secure_url
            });

        } catch (error) {
            console.error("Image upload error:", error);

            return res.status(500).json({
                message: "Upload Failed"
            });

        } finally {
            if (uploadedFilePath && fs.existsSync(uploadedFilePath)) {
                try {
                    fs.unlinkSync(uploadedFilePath);
                } catch (cleanupError) {
                    console.error(
                        "Temporary file cleanup failed:",
                        cleanupError.message
                    );
                }
            }
        }
    }
);

app.post(
    "/upload-multiple",
    authenticateToken,
    requireRole("admin", "store_owner"),
    upload.array("images", 5),
    async (req, res) => {
        const uploadedFiles = req.files || [];

        try {
            if (uploadedFiles.length === 0) {
                return res.status(400).json({
                    message: "Please select at least one image"
                });
            }

            // Validate all files before uploading
            const invalidFile = uploadedFiles.find(
                file => !file.mimetype.startsWith("image/")
            );

            if (invalidFile) {
                return res.status(400).json({
                    message: "Only image files are allowed"
                });
            }

            const imageUrls = [];

            for (const file of uploadedFiles) {
                const result = await cloudinary.uploader.upload(
                    file.path,
                    {
                        resource_type: "image"
                    }
                );

                imageUrls.push(result.secure_url);
            }

            return res.json({
                message: "Images Uploaded Successfully",
                images: imageUrls
            });

        } catch (error) {
            console.error("Multiple image upload error:", error);

            return res.status(500).json({
                message: "Unable to upload images"
            });

        } finally {
            for (const file of uploadedFiles) {
                if (file.path && fs.existsSync(file.path)) {
                    try {
                        fs.unlinkSync(file.path);
                    } catch (cleanupError) {
                        console.error(
                            "Temporary file cleanup failed:",
                            cleanupError.message
                        );
                    }
                }
            }
        }
    }
);

app.post(
    "/create-order",
    authenticateToken,
    requireRole("customer"),
    async (req, res) => {
        try {
            const products = req.body.products;
            const couponCode = String(req.body.couponCode || "").trim();

            if (
                !Array.isArray(products) ||
                products.length === 0 ||
                products.length > 100
            ) {
                return res.status(400).json({
                    message: "Please provide a valid cart"
                });
            }

            // Validate and combine duplicate product IDs
            const quantities = new Map();

            for (const item of products) {
                if (
                    !item ||
                    (typeof item.id !== "string" &&
                        typeof item.id !== "number") ||
                    String(item.id).trim() === ""
                ) {
                    return res.status(400).json({
                        message: "Invalid product ID"
                    });
                }

                const quantity = item.quantity === undefined
                    ? 1
                    : item.quantity;

                if (
                    !Number.isSafeInteger(quantity) ||
                    quantity < 1 ||
                    quantity > 100
                ) {
                    return res.status(400).json({
                        message: "Each product quantity must be an integer between 1 and 100"
                    });
                }

                const id = String(item.id);
                const combinedQuantity =
                    (quantities.get(id) || 0) + quantity;

                if (combinedQuantity > 100) {
                    return res.status(400).json({
                        message: "Maximum quantity per product is 100"
                    });
                }

                quantities.set(id, combinedQuantity);
            }

            const productIds = [...quantities.keys()];

            // Fetch trusted prices and stock from the database
            const { data: dbProducts, error: productError } =
                await supabase
                    .from("products")
                    .select("id, name, price, stock")
                    .in("id", productIds);

            if (productError) {
                console.error(
                    "Product lookup failed:",
                    productError.message
                );

                return res.status(500).json({
                    message: "Unable to validate cart products"
                });
            }

            if (
                !dbProducts ||
                dbProducts.length !== productIds.length
            ) {
                return res.status(400).json({
                    message: "One or more products were not found"
                });
            }

            let subtotalPaise = 0;

            for (const dbProduct of dbProducts) {
                const quantity = quantities.get(String(dbProduct.id));
                const price = Number(dbProduct.price);
                const stock = Number(dbProduct.stock);

                if (
                    !Number.isFinite(price) ||
                    price < 0 ||
                    !Number.isSafeInteger(Math.round(price * 100)) ||
                    !Number.isFinite(stock) ||
                    stock < 0
                ) {
                    console.error(
                        "Invalid product price or stock:",
                        dbProduct.id
                    );

                    return res.status(500).json({
                        message: "A product has invalid pricing or stock data"
                    });
                }

                if (stock < quantity) {
                    return res.status(400).json({
                        message: `${dbProduct.name} does not have enough stock`
                    });
                }

                const lineTotalPaise =
                    Math.round(price * 100) * quantity;

                if (
                    !Number.isSafeInteger(lineTotalPaise) ||
                    !Number.isSafeInteger(subtotalPaise + lineTotalPaise)
                ) {
                    return res.status(400).json({
                        message: "Cart total is too large"
                    });
                }

                subtotalPaise += lineTotalPaise;
            }

            // Calculate totals using integer paise
            const deliveryPaise = 4000; // ₹40
            const gstPaise = Math.round(subtotalPaise * 0.05);
            const couponResult = await calculateCouponDiscount(
    couponCode,
    subtotalPaise
);

if (!couponResult.success) {
    return res.status(400).json({
        message: couponResult.message || "Invalid coupon"
    });
}

const discountPaise = couponResult.discountPaise;
            const grandTotalPaise =
                subtotalPaise +
                deliveryPaise +
                gstPaise -
                discountPaise;

            if (
                !Number.isSafeInteger(grandTotalPaise) ||
                grandTotalPaise < 100
            ) {
                return res.status(400).json({
                    message: "Invalid payment amount"
                });
            }

            // Create the Razorpay payment order
            const razorpayOrder = await razorpay.orders.create({
    amount: grandTotalPaise,
    currency: "INR",
    receipt: `receipt_${Date.now()}`,
    notes: {
        customerEmail: String(req.user.email).trim().toLowerCase()
    }
});

            return res.status(201).json({
                ...razorpayOrder,
                pricing: {
                    subtotal: subtotalPaise / 100,
                    delivery: deliveryPaise / 100,
                    gst: gstPaise / 100,
                    discount: discountPaise / 100,
                    grandTotal: grandTotalPaise / 100
                }
            });

        } catch (error) {
            console.error(
                "Razorpay order creation failed:",
                error.message
            );

            return res.status(500).json({
                message: "Unable to create payment order. Please try again."
            });
        }
    }
);
app.get("/bestsellers", async (req, res) => {
    const { data, error } = await supabase
        .from("products")
        .select("*")
        .order("sold", { ascending: false })
        .limit(5);

    if (error) {
        return res.status(500).json(error);
    }

    res.json(data);
});

app.post(
    "/verify-payment",
    authenticateToken,
    requireRole("customer"),
    async (req, res) => {
        try {
            const {
                razorpay_order_id,
                razorpay_payment_id,
                razorpay_signature
            } = req.body;

            if (
                typeof razorpay_order_id !== "string" ||
                typeof razorpay_payment_id !== "string" ||
                typeof razorpay_signature !== "string" ||
                !/^order_[A-Za-z0-9]+$/.test(razorpay_order_id) ||
                !/^pay_[A-Za-z0-9]+$/.test(razorpay_payment_id) ||
                !/^[a-fA-F0-9]{64}$/.test(razorpay_signature)
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid payment verification details"
                });
            }

            const secret = process.env.RAZORPAY_KEY_SECRET;

            if (!secret) {
                console.error("Razorpay secret is not configured");

                return res.status(500).json({
                    success: false,
                    message: "Payment verification is temporarily unavailable"
                });
            }

            // Verify the checkout signature using a timing-safe comparison
            const expectedSignature = crypto
                .createHmac("sha256", secret)
                .update(
                    `${razorpay_order_id}|${razorpay_payment_id}`
                )
                .digest();

            const receivedSignature = Buffer.from(
                razorpay_signature,
                "hex"
            );

            if (
                receivedSignature.length !== expectedSignature.length ||
                !crypto.timingSafeEqual(
                    expectedSignature,
                    receivedSignature
                )
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Payment signature verification failed"
                });
            }

            // Fetch authoritative order and payment details from Razorpay
            const [rzpOrder, payment] = await Promise.all([
                razorpay.orders.fetch(razorpay_order_id),
                razorpay.payments.fetch(razorpay_payment_id)
            ]);

            const customerEmail = String(
                req.user.email || ""
            ).trim().toLowerCase();

            const orderCustomerEmail = String(
                rzpOrder.notes?.customerEmail || ""
            ).trim().toLowerCase();

            // Confirm order ownership and payment/order linkage
            if (
                rzpOrder.id !== razorpay_order_id ||
                orderCustomerEmail !== customerEmail ||
                payment.id !== razorpay_payment_id ||
                payment.order_id !== razorpay_order_id
            ) {
                return res.status(403).json({
                    success: false,
                    message: "Payment does not match this customer's order"
                });
            }

            // Verify the amount and currency against Razorpay's order record
            if (
                payment.amount !== rzpOrder.amount ||
                payment.currency !== rzpOrder.currency ||
                rzpOrder.currency !== "INR"
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Payment amount or currency does not match"
                });
            }

            // Only a captured payment is considered successful
            if (
                payment.status !== "captured" ||
                payment.captured !== true ||
                rzpOrder.status !== "paid"
            ) {
                return res.status(409).json({
                    success: false,
                    message: "Payment is not yet confirmed as captured"
                });
            }

            return res.json({
                success: true,
                message: "Payment verified successfully",
                razorpay_order_id: rzpOrder.id,
                razorpay_payment_id: payment.id,
                amount: payment.amount,
                currency: payment.currency
            });

        } catch (error) {
            console.error(
                "Payment verification error:",
                error.message
            );

            return res.status(500).json({
                success: false,
                message: "Unable to verify payment at this time"
            });
        }
    }
);

app.post(
    "/products/:id/review",
    authenticateToken,
    requireRole("customer"),
    async (req, res) => {
        try {
            const productId = Number(req.params.id);
            const rating = Number(req.body.rating);
            const comment = String(req.body.comment || "").trim();

            if (!Number.isSafeInteger(productId) || productId <= 0) {
                return res.status(400).json({
                    message: "Invalid product ID"
                });
            }

            if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
                return res.status(400).json({
                    message: "Rating must be from 1 to 5"
                });
            }

            if (!comment || comment.length > 500) {
                return res.status(400).json({
                    message: "Comment is required and must be 500 characters or fewer"
                });
            }

            // Confirm that the product exists
            const { data: product, error: productError } = await supabase
                .from("products")
                .select("id")
                .eq("id", productId)
                .maybeSingle();

            if (productError) {
                console.error("Product lookup failed:", productError.message);
                return res.status(500).json({
                    message: "Unable to find product"
                });
            }

            if (!product) {
                return res.status(404).json({
                    message: "Product not found"
                });
            }

            // Save review in the separate reviews table
            const { error: reviewError } = await supabase
                .from("reviews")
                .insert({
                    productId: productId,
                    user: req.user.name || req.user.email,
                    rating: rating,
                    comment: comment
                });

            if (reviewError) {
                console.error("Review insert failed:", reviewError.message);
                return res.status(500).json({
                    message: "Unable to save review"
                });
            }

            return res.json({
                message: "Review added successfully!"
            });

        } catch (error) {
            console.error("Review route error:", error.message);

            return res.status(500).json({
                message: "Server error while adding review"
            });
        }
    }
);
app.get("/products/:id/reviews", async (req, res) => {
    try {
        const productId = Number(req.params.id);

        if (!Number.isSafeInteger(productId) || productId <= 0) {
            return res.status(400).json({
                message: "Invalid product ID"
            });
        }

        const { data: reviews, error } = await supabase
            .from("reviews")
            .select("id, productId, user, rating, comment, createdAt")
            .eq("productId", productId)
            .order("createdAt", { ascending: false });

        if (error) {
            console.error("Review loading failed:", error.message);

            return res.status(500).json({
                message: "Unable to load reviews"
            });
        }

        return res.json(reviews || []);

    } catch (error) {
        console.error("Review GET route error:", error.message);

        return res.status(500).json({
            message: "Server error while loading reviews"
        });
    }
});
app.get("/related/:category", async (req, res) => {

    const { data, error } = await supabase
        .from("products")
        .select("*")
        .eq("category", req.params.category);

    if (error) {
        return res.status(500).json(error);
    }

    res.json(data);

});

app.post("/signup", async (req, res) => {

    const { name, email, password } = req.body;

        const hashedPassword = await 
        bcrypt.hash(password, 10);

console.log("Hash created:", hashedPassword);

         const { data, error } = await supabase
        .from("users")

.insert([
{
    name,
    email,
    password: hashedPassword,
    role: "customer"
}
])
        .select();

    if (error) {
        return res.status(500).json({
            message: error.message
        });
    }

    res.json({
        message: "Signup Successful"
        
    });

});

app.post(
    "/admin/store-owners",
    authenticateToken,
    requireRole("admin"),
    async (req, res) => {

        try {

            const {
                name,
                email,
                phone,
                password,
                storeName,
                category,
                address
            } = req.body;

            if (
                !name ||
                !email ||
                !password ||
                !storeName ||
                !category ||
                !address
            ) {
                return res.status(400).json({
                    message: "Please fill all required fields"
                });
            }

            // Check whether email already exists
            const { data: existingUser } = await supabase
                .from("users")
                .select("id")
                .eq("email", email)
                .maybeSingle();

            if (existingUser) {
                return res.status(400).json({
                    message: "User with this email already exists"
                });
            }

            // Hash password
            const hashedPassword =
                await bcrypt.hash(password, 10);

            // Create Store Owner
            const { data: newUser, error: userError } =
                await supabase
                    .from("users")
                    .insert([{
                        name: name,
                        email: email,
                        phone: phone,
                        password: hashedPassword,
                        role: "store_owner"
                    }])
                    .select()
                    .single();

            if (userError) {

                return res.status(500).json({
                    message: userError.message
                });

            }

            // Create Store
            const { data: newStore, error: storeError } =
                await supabase
                    .from("stores")
                    .insert([{
                        owner_id: newUser.id,
                        store_name: storeName,
                        category: category,
                        address: address
                    }])
                    .select()
                    .single();

            if (storeError) {

                // Remove user if store creation fails
                await supabase
                    .from("users")
                    .delete()
                    .eq("id", newUser.id);

                return res.status(500).json({
                    message: storeError.message
                });

            }

            res.json({
                message: "Store Owner Created Successfully",
                storeOwner: {
                    id: newUser.id,
                    name: newUser.name,
                    email: newUser.email,
                    role: newUser.role
                },
                store: newStore
            });

        } catch (error) {

            console.error(
                "Create Store Owner error:",
                error
            );

            res.status(500).json({
                message: error.message
            });

        }

    }
);

app.post("/login", async (req, res) => {

    const { email, password } = req.body;

    // Check users table
    const { data: user } = await supabase
        .from("users")
        .select("*")
        .eq("email", email)
        .single();

    if (user) {

        const match = await bcrypt.compare(password, user.password);

        if (match) {
    const { password: userPassword, ...safeUser } = user;

    const token = jwt.sign(
        {
            id: user.id,
            role: user.role,
            email: user.email
        },
        JWT_SECRET,
        { expiresIn: "7d" }
    );

    return res.json({
        message: "Login Successful",
        token,
        user: safeUser
    });
}
    }

    // Check deliveryPartners table
    const { data: partner } = await supabase
        .from("deliveryPartners")
        .select("*")
        .eq("email", email)
        .single();

    if (partner) {

    // Check whether the delivery partner is blocked
    if (partner.blocked === true) {
        return res.status(403).json({
            message: "Your account has been blocked. Please contact admin."
        });
    }

    const match = await bcrypt.compare(password, partner.password);

    if (match) {
    const { password: partnerPassword, ...safePartner } = partner;

    const token = jwt.sign(
        {
            id: partner.id,
            role: "delivery",
            email: partner.email
        },
        JWT_SECRET,
        { expiresIn: "7d" }
    );

    return res.json({
        message: "Login Successful",
        token,
        user: {
            ...safePartner,
            role: "delivery"
        }
    });
}
    }
console.log("Login Email:", email);
    // Check admins table
const { data: admin } = await supabase
    .from("admins")
    .select("*")
    .eq("email", email)
    .single();

if (admin) {

   const isAdminPasswordMatch =
    admin.password.startsWith("$2")
        ? await bcrypt.compare(password, admin.password)
        : password === admin.password;

if (isAdminPasswordMatch) {

    // Upgrade an old plain-text password to bcrypt
    if (!admin.password.startsWith("$2")) {
        const hashedAdminPassword = await bcrypt.hash(password, 12);

        const { error: passwordUpdateError } = await supabase
            .from("admins")
            .update({ password: hashedAdminPassword })
            .eq("id", admin.id);

        if (passwordUpdateError) {
            console.error("Admin password upgrade failed:", passwordUpdateError);
            return res.status(500).json({
                message: "Unable to complete login."
            });
        }
    }
        const { password: adminPassword, ...safeAdmin } = admin;

const token = jwt.sign(
    {
        id: admin.id,
        role: "admin",
        email: admin.email
    },
    JWT_SECRET,
    { expiresIn: "7d" }
);

return res.json({
    message: "Login Successful",
    token,
    user: {
        ...safeAdmin,
        role: "admin"
    }
});

    }

}

    return res.status(401).json({
        message: "Invalid Email or Password"
    });

});
console.log("Backend current time:", new Date().toISOString());

app.post(
    "/orders",
    authenticateToken,
    requireRole("customer"),
    async (req, res) => {
        try {
            const {
                customerName,
                phone,
                address,
                products,
                payment,
                razorpay_order_id,
                razorpay_payment_id
            } = req.body;

            // 1. Validate customer details
            if (
                typeof customerName !== "string" ||
                !customerName.trim() ||
                typeof phone !== "string" ||
                !phone.trim() ||
                typeof address !== "string" ||
                !address.trim()
            ) {
                return res.status(400).json({
                    message: "Valid customer and delivery details are required"
                });
            }

            if (
                !Array.isArray(products) ||
                products.length === 0 ||
                products.length > 100
            ) {
                return res.status(400).json({
                    message: "Invalid order products"
                });
            }

            if (
                typeof payment !== "string" ||
                !payment.trim()
            ) {
                return res.status(400).json({
                    message: "Payment method is required"
                });
            }

            const isCOD = payment === "Cash on Delivery";

            // 2. Validate quantities and combine duplicate product IDs
            const cart = new Map();

            for (const item of products) {
                const id = Number(item?.id);
                const quantity = Number(item?.quantity ?? 1);

                if (
                    !Number.isSafeInteger(id) ||
                    id <= 0 ||
                    !Number.isSafeInteger(quantity) ||
                    quantity < 1 ||
                    quantity > 100
                ) {
                    return res.status(400).json({
                        message: "Invalid product ID or quantity"
                    });
                }

                const combined = (cart.get(id) || 0) + quantity;

                if (combined > 100) {
                    return res.status(400).json({
                        message: "Maximum quantity per product is 100"
                    });
                }

                cart.set(id, combined);
            }

            const productIds = [...cart.keys()];

            // 3. Get real product prices and stock from Supabase
            const {
                data: dbProducts,
                error: productError
            } = await supabase
                .from("products")
                .select("id, name, price, image, images, category, stock, store_id, is_returnable")
                .in("id", productIds);

            if (productError) {
                console.error(
                    "Product lookup failed:",
                    productError.message
                );

                return res.status(500).json({
                    message: "Unable to validate products"
                });
            }

            if (
                !dbProducts ||
                dbProducts.length !== productIds.length
            ) {
                return res.status(400).json({
                    message: "One or more products were not found"
                });
            }

            const productMap = new Map(
                dbProducts.map(product => [
                    Number(product.id),
                    product
                ])
            );

            let subtotalPaise = 0;
            const orderProducts = [];

            for (const [id, quantity] of cart.entries()) {
                const product = productMap.get(id);
                const price = Number(product.price);
                const stock = Number(product.stock);

                if (
                    !Number.isFinite(price) ||
                    price < 0 ||
                    !Number.isFinite(stock) ||
                    stock < 0
                ) {
                    return res.status(400).json({
                        message: "Invalid price or stock for " + product.name
                    });
                }

                if (stock < quantity) {
                    return res.status(409).json({
                        message: product.name +
                            " has insufficient stock"
                    });
                }

                const pricePaise = Math.round(price * 100);

                if (
                    Math.abs(price * 100 - pricePaise) > 0.000001
                ) {
                    return res.status(400).json({
                        message: "Invalid product price configuration"
                    });
                }

                subtotalPaise += pricePaise * quantity;

                orderProducts.push({
    id: product.id,
    name: product.name,
    price: pricePaise / 100,
    image: product.image || "",
    images: Array.isArray(product.images)
        ? product.images
        : [],
    category: product.category || "",
    quantity,
    store_id: product.store_id,
    is_returnable: product.is_returnable === true
});
            }

            if (!Number.isSafeInteger(subtotalPaise)) {
                return res.status(400).json({
                    message: "Order amount is too large"
                });
            }

            // 4. Calculate totals on the server
            const deliveryPaise = 4000;
const gstPaise = Math.round(subtotalPaise * 0.05);

const couponCode = String(req.body.couponCode || "").trim();

const couponResult = await calculateCouponDiscount(
    couponCode,
    subtotalPaise
);

if (!couponResult.success) {
    return res.status(400).json({
        message: couponResult.message || "Invalid coupon"
    });
}

const discountPaise = couponResult.discountPaise;

            const grandTotalPaise =
                subtotalPaise +
                deliveryPaise +
                gstPaise -
                discountPaise;

            if (!Number.isSafeInteger(grandTotalPaise)) {
                return res.status(400).json({
                    message: "Order amount is too large"
                });
            }

            const subtotal = subtotalPaise / 100;
            const delivery = deliveryPaise / 100;
            const gst = gstPaise / 100;
            const discount = discountPaise / 100;
            const grandTotal = grandTotalPaise / 100;

            // 5. Verify online payment directly with Razorpay
            let paymentVerified = false;

            if (!isCOD) {
                if (
                    typeof razorpay_order_id !== "string" ||
                    typeof razorpay_payment_id !== "string" ||
                    !razorpay_order_id ||
                    !razorpay_payment_id
                ) {
                    return res.status(400).json({
                        message: "Razorpay payment details are required"
                    });
                }

                let razorpayOrder;
                let razorpayPayment;

                try {
                    [
                        razorpayOrder,
                        razorpayPayment
                    ] = await Promise.all([
                        razorpay.orders.fetch(razorpay_order_id),
                        razorpay.payments.fetch(razorpay_payment_id)
                    ]);
                } catch (error) {
                    console.error(
                        "Razorpay verification failed:",
                        error.message
                    );

                    return res.status(400).json({
                        message: "Unable to verify payment"
                    });
                }

                const orderEmail =
                    razorpayOrder.notes?.customerEmail;

                if (
                    razorpayOrder.id !== razorpay_order_id ||
                    razorpayOrder.status !== "paid" ||
                    Number(razorpayOrder.amount) !== grandTotalPaise ||
                    razorpayOrder.currency !== "INR" ||
                    typeof orderEmail !== "string" ||
                    orderEmail.toLowerCase() !==
                        req.user.email.toLowerCase() ||
                    razorpayPayment.id !== razorpay_payment_id ||
                    razorpayPayment.order_id !== razorpay_order_id ||
                    razorpayPayment.status !== "captured" ||
                    razorpayPayment.captured !== true ||
                    Number(razorpayPayment.amount) !== grandTotalPaise ||
                    razorpayPayment.currency !== "INR"
                ) {
                    return res.status(400).json({
                        message: "Payment verification failed"
                    });
                }

                paymentVerified = true;
            }

            // 6. Server-controlled status and secure delivery OTP
            const orderStatus = paymentVerified
                ? "Payment Verified"
                : "Pending";

            const deliveryOtp =
                crypto.randomInt(1000, 10000).toString();

            // 7. Atomically deduct stock and create the order
            const {
                data: order,
                error: orderError
            } = await supabase.rpc("place_order_atomic", {
                p_customer_name: customerName.trim(),
                p_email: req.user.email,
                p_phone: phone.trim(),
                p_address: address.trim(),
                p_products: orderProducts,
                p_subtotal: subtotal,
                p_delivery: delivery,
                p_gst: gst,
                p_discount: discount,
                p_grand_total: grandTotal,
                p_payment: payment,
                p_status: orderStatus,
                p_razorpay_order_id: paymentVerified
                    ? razorpay_order_id
                    : null,
                p_razorpay_payment_id: paymentVerified
                    ? razorpay_payment_id
                    : null,
                p_delivery_otp: deliveryOtp,
                p_payment_verified: paymentVerified
            });

            if (orderError) {
    console.error("Atomic order creation failed:", {
        message: orderError.message,
        code: orderError.code,
        details: orderError.details,
        hint: orderError.hint
    });

                if (
                    orderError.message?.includes(
                        "insufficient stock"
                    )
                ) {
                    return res.status(409).json({
                        message: "Stock changed. Please refresh your cart."
                    });
                }

                if (
                    orderError.code === "23505" &&
                    paymentVerified
                ) {
                    return res.status(409).json({
                        message: "This payment has already been used"
                    });
                }

                return res.status(500).json({
                    message: "Unable to place order"
                });
            }

            // 8. Notification failures must not undo a saved order
            try {
                const { data: user } = await supabase
                    .from("users")
                    .select("fcmToken")
                    .eq("email", req.user.email)
                    .maybeSingle();

                if (user?.fcmToken) {
                    await sendNotification(
                        user.fcmToken,
                        "Order Confirmed",
                        "Your order has been placed successfully."
                    );
                }
            } catch (notificationError) {
                console.error(
                    "Order notification failed:",
                    notificationError.message
                );
            }
            // 9. Notify relevant store owners about new orders
try {
    const storeIds = [
        ...new Set(
            orderProducts
                .map(product => product.store_id)
                .filter(id => id !== null && id !== undefined)
                .map(Number)
        )
    ];

    if (storeIds.length > 0) {
        const { data: stores, error: storesError } =
            await supabase
                .from("stores")
                .select("id, owner_id, store_name")
                .in("id", storeIds);

        if (storesError) throw storesError;

        const ownerIds = [
            ...new Set(
                (stores || [])
                    .map(store => store.owner_id)
                    .filter(id => id !== null && id !== undefined)
            )
        ];

        if (ownerIds.length > 0) {
            const { data: owners, error: ownersError } =
                await supabase
                    .from("users")
                    .select("id, fcmToken")
                    .in("id", ownerIds);

            if (ownersError) throw ownersError;

            for (const store of stores || []) {
                const owner = (owners || []).find(
                    user => Number(user.id) === Number(store.owner_id)
                );

                if (owner?.fcmToken) {
                    await sendNotification(
                        owner.fcmToken,
                        "🛍️ New Store Order!",
                        `A new order #${order.id} contains products from ${store.store_name}.`
                    );
                }
            }
        }
    }
} catch (notificationError) {
    console.error(
        "Store owner notification failed:",
        notificationError.message
    );
}

            return res.status(201).json({
                message: "Order Placed Successfully",
                order
            });

        } catch (error) {
            console.error(
                "Create order error:",
                error.message
            );

            return res.status(500).json({
                message: "Unable to place order"
            });
        }
    }
);
app.get(
    "/myorders/:email",
    authenticateToken,
    requireRole("customer"),
    async (req, res) => {
        try {
            // Customers may access only their own orders
            if (
                !req.user.email ||
                req.params.email.toLowerCase() !==
                    req.user.email.toLowerCase()
            ) {
                return res.status(403).json({
                    message: "Access denied"
                });
            }

            const { data, error } = await supabase
                .from("orders")
                .select("*")
                .eq("email", req.user.email)
                .order("id", { ascending: false });

            if (error) {
                console.error("Customer orders lookup failed:", error.message);

                return res.status(500).json({
                    message: "Unable to load your orders"
                });
            }

            return res.json(data || []);

        } catch (error) {
            console.error("My orders route error:", error.message);

            return res.status(500).json({
                message: "Server error while loading your orders"
            });
        }
    }
);

app.delete(
    "/orders/:id",
    authenticateToken,
    requireRole("admin"),
    async (req, res) => {
        try {
            const { data: order, error: fetchError } = await supabase
                .from("orders")
                .select("id, status")
                .eq("id", req.params.id)
                .maybeSingle();

            if (fetchError) {
                console.error("Order lookup failed:", fetchError.message);
                return res.status(500).json({
                    message: "Unable to retrieve order"
                });
            }

            if (!order) {
                return res.status(404).json({
                    message: "Order not found"
                });
            }

            if (["Delivered", "Cancelled"].includes(order.status)) {
                return res.status(400).json({
                    message: `Cannot cancel an order with status: ${order.status}`
                });
            }

            const { data, error } = await supabase
                .from("orders")
                .update({ status: "Cancelled" })
                .eq("id", req.params.id)
                .select("id");

            if (error) {
                console.error("Order cancellation failed:", error.message);
                return res.status(500).json({
                    message: "Unable to cancel order"
                });
            }

            if (!data || data.length === 0) {
                return res.status(409).json({
                    message: "Order status changed. Please refresh."
                });
            }

            return res.json({
                message: "Order Cancelled Successfully"
            });

        } catch (error) {
            console.error("Order cancellation error:", error.message);
            return res.status(500).json({
                message: "Server error while cancelling order"
            });
        }
    }
);

app.post(
    "/orders/:id/cancel",
    authenticateToken,
    requireRole("customer"),
    async (req, res) => {
        try {
            const userEmail = req.user.email;

            if (!userEmail) {
                return res.status(403).json({
                    message: "Customer identity could not be verified"
                });
            }

            const { data: order, error: fetchError } = await supabase
                .from("orders")
                .select("id, email, status")
                .eq("id", req.params.id)
                .eq("email", userEmail)
                .maybeSingle();

            if (fetchError) {
                console.error("Order lookup failed:", fetchError.message);
                return res.status(500).json({
                    message: "Unable to retrieve order"
                });
            }

            if (!order) {
                return res.status(404).json({
                    message: "Order not found"
                });
            }

            const cancellableStatuses = ["Pending", "Confirmed"];

            if (!cancellableStatuses.includes(order.status)) {
                return res.status(400).json({
                    message: "This order can no longer be cancelled"
                });
            }

            const { data: updatedOrder, error: updateError } = await supabase
                .from("orders")
                .update({ status: "Cancelled" })
                .eq("id", order.id)
                .eq("email", userEmail)
                .in("status", cancellableStatuses)
                .select("id");

            if (updateError) {
                console.error("Order cancellation failed:", updateError.message);
                return res.status(500).json({
                    message: "Unable to cancel order"
                });
            }

            if (!updatedOrder || updatedOrder.length === 0) {
                return res.status(409).json({
                    message: "Order status changed. Please refresh and try again."
                });
            }

            return res.json({
                message: "Order Cancelled Successfully"
            });

        } catch (error) {
            console.error("Customer cancellation error:", error.message);

            return res.status(500).json({
                message: "Server error while cancelling order"
            });
        }
    }
);

app.get(
    "/orders",
    authenticateToken,
    requireRole("admin", "delivery"),
    async (req, res) => {
        const { data, error } = await supabase
            .from("orders")
            .select("*")
            .order("id", { ascending: false });

        if (error) {
            return res.status(500).json({
                message: error.message
            });
        }

        // Admins can see all orders.
        // Delivery partners receive only their assigned orders.
        if (req.user.role === "admin") {
            return res.json(data);
        }

        const assignedOrders = data.filter(
            order =>
                order.deliveryPartnerEmail &&
                order.deliveryPartnerEmail.toLowerCase() ===
                    req.user.email.toLowerCase()
        );

        return res.json(assignedOrders);
    }
);

app.put(
    "/orders/:id",
    authenticateToken,
    requireRole("admin"),
    async (req, res) => {
        try {
            const allowedStatuses = [
                "Pending",
                "Confirmed",
                "Preparing",
                "Ready",
                "Out for Delivery",
                "Delivered",
                "Cancelled"
            ];

            const newStatus = req.body.status;

            if (!allowedStatuses.includes(newStatus)) {
                return res.status(400).json({
                    message: "Invalid order status"
                });
            }

            // Fetch the current order before updating
            const { data: order, error: fetchError } = await supabase
                .from("orders")
                .select("id, status, deliveryPartnerEmail, earning")
                .eq("id", req.params.id)
                .maybeSingle();

            if (fetchError) {
                console.error("Order lookup failed:", fetchError.message);
                return res.status(500).json({
                    message: "Unable to retrieve order"
                });
            }

            if (!order) {
                return res.status(404).json({
                    message: "Order not found"
                });
            }

            // Avoid repeating delivery-stat updates for an already delivered order
            if (order.status === "Delivered" && newStatus === "Delivered") {
                return res.json({
                    message: "Order is already delivered"
                });
            }

            const { error: updateError } = await supabase
                .from("orders")
                .update({
    status: newStatus,
    ...(newStatus === "Delivered" && order.status !== "Delivered"
        ? { delivered_at: new Date().toISOString() }
        : {})
})
                .eq("id", req.params.id);

            if (updateError) {
                console.error("Order update failed:", updateError.message);
                return res.status(500).json({
                    message: "Unable to update order"
                });
            }

            // Restore delivery partner availability and update statistics
            if (
                newStatus === "Delivered" &&
                order.status !== "Delivered" &&
                order.deliveryPartnerEmail
            ) {
                const { data: partner, error: partnerError } = await supabase
                    .from("deliveryPartners")
                    .select("totalDeliveries, totalEarnings")
                    .eq("email", order.deliveryPartnerEmail)
                    .maybeSingle();

                if (partnerError) {
                    console.error(
                        "Delivery partner lookup failed:",
                        partnerError.message
                    );

                    return res.status(500).json({
                        message: "Order delivered, but partner statistics need attention"
                    });
                }

                if (partner) {
                    const { error: partnerUpdateError } = await supabase
                        .from("deliveryPartners")
                        .update({
                            status: "Available",
                            totalDeliveries:
                                Number(partner.totalDeliveries || 0) + 1,
                            totalEarnings:
                                Number(partner.totalEarnings || 0) +
                                Number(order.earning || 0)
                        })
                        .eq("email", order.deliveryPartnerEmail);

                    if (partnerUpdateError) {
                        console.error(
                            "Partner statistics update failed:",
                            partnerUpdateError.message
                        );

                        return res.status(500).json({
                            message: "Order updated, but partner statistics need attention"
                        });
                    }
                }
            }

            return res.json({
                message: "Order Updated Successfully"
            });

        } catch (error) {
            console.error("Order update error:", error.message);

            return res.status(500).json({
                message: "Server error while updating order"
            });
        }
    }
);
app.post(
    "/delivery-partners",
    authenticateToken,
    requireRole("admin"),
    async (req, res) => {
        try {
            const name =
                typeof req.body.name === "string"
                    ? req.body.name.trim()
                    : "";

            const email =
                typeof req.body.email === "string"
                    ? req.body.email.trim().toLowerCase()
                    : "";

            const phone =
                typeof req.body.phone === "string"
                    ? req.body.phone.trim()
                    : "";

            const password = req.body.password;

            if (!name || !email || !phone || !password) {
                return res.status(400).json({
                    message: "Please fill all required fields"
                });
            }

            if (
                name.length > 100 ||
                email.length > 254 ||
                phone.length > 20
            ) {
                return res.status(400).json({
                    message: "One or more fields exceed the allowed length"
                });
            }

            if (
                !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
            ) {
                return res.status(400).json({
                    message: "Please enter a valid email address"
                });
            }

            if (
                typeof password !== "string" ||
                password.length < 8 ||
                password.length > 72
            ) {
                return res.status(400).json({
                    message: "Password must be between 8 and 72 characters"
                });
            }

            // Hash the password before storing it
            const hashedPassword = await bcrypt.hash(password, 10);

            const { data, error } = await supabase
                .from("deliveryPartners")
                .insert([{
                    name,
                    email,
                    phone,
                    password: hashedPassword,
                    rating: 5,
                    status: "Available",
                    totalDeliveries: 0,
                    totalEarnings: 0
                }])
                .select(
                    "id, name, email, phone, rating, status, totalDeliveries, totalEarnings"
                );

            if (error) {
                if (error.code === "23505") {
                    return res.status(409).json({
                        message: "A delivery partner with this email already exists"
                    });
                }

                console.error(
                    "Add delivery partner database error:",
                    error.message
                );

                return res.status(500).json({
                    message: "Unable to create delivery partner"
                });
            }

            if (!data || data.length === 0) {
                return res.status(500).json({
                    message: "Delivery partner creation could not be confirmed"
                });
            }

            return res.status(201).json({
                message: "Delivery Partner Added Successfully",
                partner: data[0]
            });

        } catch (error) {
            console.error(
                "Add delivery partner error:",
                error.message
            );

            return res.status(500).json({
                message: "Server error while creating delivery partner"
            });
        }
    }
);
app.get(
    "/delivery-partners",
    authenticateToken,
    requireRole("admin"),
    async (req, res) => {
        try {
            const { data, error } = await supabase
                .from("deliveryPartners")
                .select(`
                    id,
                    name,
                    email,
                    phone,
                    rating,
                    status,
                    totalDeliveries,
                    totalEarnings,
                    blocked
                `);

            if (error) {
                console.error(
                    "Delivery partner lookup failed:",
                    error.message
                );

                return res.status(500).json({
                    message: "Unable to load delivery partners"
                });
            }

            return res.json(data || []);

        } catch (error) {
            console.error(
                "Delivery partner route error:",
                error.message
            );

            return res.status(500).json({
                message: "Server error while loading delivery partners"
            });
        }
    }
);

app.delete(
    "/delivery-partners/:id",
    authenticateToken,
    requireRole("admin"),
    async (req, res) => {
        try {
            const { id } = req.params;

            if (!id || !id.trim()) {
                return res.status(400).json({
                    message: "Delivery partner ID is required"
                });
            }

            // Check whether the delivery partner exists
            const { data: partner, error: partnerError } = await supabase
                .from("deliveryPartners")
                .select("id, name")
                .eq("id", id)
                .maybeSingle();

            if (partnerError) {
                console.error(
                    "Partner lookup failed:",
                    partnerError.message
                );

                return res.status(500).json({
                    message: "Unable to retrieve delivery partner"
                });
            }

            if (!partner) {
                return res.status(404).json({
                    message: "Delivery partner not found"
                });
            }

            // Check for active deliveries before deletion
            const { data: activeOrders, error: ordersError } = await supabase
                .from("orders")
                .select("id")
                .eq("deliveryPartnerId", partner.id)
                .in("status", [
                    "Out for Delivery",
                    "Preparing",
                    "Ready"
                ])
                .limit(1);

            if (ordersError) {
                console.error(
                    "Active delivery lookup failed:",
                    ordersError.message
                );

                return res.status(500).json({
                    message: "Unable to verify the partner's active deliveries"
                });
            }

            if (activeOrders && activeOrders.length > 0) {
                return res.status(409).json({
                    message: "Cannot delete a delivery partner with active deliveries"
                });
            }

            // Delete only after the checks pass
            const { data: deletedPartner, error: deleteError } = await supabase
                .from("deliveryPartners")
                .delete()
                .eq("id", partner.id)
                .select("id");

            if (deleteError) {
                console.error(
                    "Partner deletion failed:",
                    deleteError.message
                );

                return res.status(500).json({
                    message: "Unable to delete delivery partner"
                });
            }

            if (!deletedPartner || deletedPartner.length === 0) {
                return res.status(409).json({
                    message: "Partner could not be deleted"
                });
            }

            return res.json({
                message: "Delivery Partner Deleted Successfully"
            });

        } catch (error) {
            console.error(
                "Delete delivery partner error:",
                error.message
            );

            return res.status(500).json({
                message: "Server error while deleting delivery partner"
            });
        }
    }
);

app.put(
    "/assign-delivery/:id",
    authenticateToken,
    requireRole("admin"),
    async (req, res) => {
        try {
            const orderId = req.params.id;

            const partnerEmail =
                typeof req.body.email === "string"
                    ? req.body.email.trim().toLowerCase()
                    : "";

            if (!orderId || !String(orderId).trim()) {
                return res.status(400).json({
                    message: "Order ID is required"
                });
            }

            if (!partnerEmail) {
                return res.status(400).json({
                    message: "Delivery partner email is required"
                });
            }

            // Retrieve order for validation
            const { data: order, error: orderFetchError } =
                await supabase
                    .from("orders")
                    .select("id, status, deliveryPartnerId")
                    .eq("id", orderId)
                    .maybeSingle();

            if (orderFetchError) {
                console.error(orderFetchError.message);
                return res.status(500).json({
                    message: "Unable to retrieve order"
                });
            }

            if (!order) {
                return res.status(404).json({
                    message: "Order not found"
                });
            }

            if (["Delivered", "Cancelled"].includes(order.status)) {
                return res.status(409).json({
                    message: "Delivered or cancelled orders cannot be assigned"
                });
            }

            if (order.deliveryPartnerId) {
                return res.status(409).json({
                    message: "This order already has a delivery partner assigned"
                });
            }

            // Retrieve partner notification details
            const { data: partner, error: partnerError } =
                await supabase
                    .from("deliveryPartners")
                    .select("name, email, fcmToken")
                    .ilike("email", partnerEmail)
                    .maybeSingle();

            if (partnerError) {
                console.error(partnerError.message);
                return res.status(500).json({
                    message: "Unable to retrieve delivery partner"
                });
            }

            if (!partner) {
                return res.status(404).json({
                    message: "Delivery partner not found"
                });
            }

            // Atomic assignment through PostgreSQL function
            const { data: assignment, error: assignmentError } =
                await supabase.rpc("assign_delivery_job", {
                    p_job_type: "normal",
                    p_job_id: order.id,
                    p_partner_email: partner.email,
                    p_pickup_note: null
                });

            if (assignmentError) {
                console.error(
                    "Delivery assignment error:",
                    assignmentError.message
                );

                const message = assignmentError.message || "";

                if (message.includes("not found")) {
                    return res.status(404).json({
                        message: "Delivery partner not found"
                    });
                }

                if (
                    message.includes("not available") ||
                    message.includes("active job") ||
                    message.includes("already") ||
                    message.includes("not available for assignment")
                ) {
                    return res.status(409).json({
                        message: message
                    });
                }

                return res.status(500).json({
                    message: "Unable to assign delivery partner"
                });
            }

            // Send notification after successful assignment
            if (partner.fcmToken) {
                try {
                    await sendNotification(
                        partner.fcmToken,
                        "🛵 New Delivery",
                        "A new order has been assigned to you."
                    );
                } catch (notificationError) {
                    console.error(
                        "Delivery notification failed:",
                        notificationError.message
                    );
                }
            }

            return res.json({
                message: "Delivery Partner Assigned Successfully",
                assignment
            });

        } catch (error) {
            console.error(
                "Assign delivery error:",
                error.message
            );

            return res.status(500).json({
                message: "Server error while assigning delivery"
            });
        }
    }
);
app.put(
    "/delivery-partners/status",
    authenticateToken,
    requireRole("delivery"),
    async (req, res) => {
        try {
            const { status } = req.body;

            const allowedStatuses = ["Available", "Busy", "Offline"];

            if (!allowedStatuses.includes(status)) {
                return res.status(400).json({
                    message: "Invalid delivery status"
                });
            }

            const { data: result, error } =
                await supabase.rpc("set_delivery_partner_status", {
                    p_partner_email: req.user.email,
                    p_status: status
                });

            if (error) {
                console.error(
                    "Delivery status update failed:",
                    error.message
                );

                if (error.message.includes("Delivery partner not found")) {
                    return res.status(404).json({
                        message: "Delivery partner not found"
                    });
                }

                if (
                    error.message.includes("active delivery") ||
                    error.message.includes("active return pickup")
                ) {
                    return res.status(409).json({
                        message: error.message
                    });
                }

                if (error.message.includes("Invalid delivery status")) {
                    return res.status(400).json({
                        message: "Invalid delivery status"
                    });
                }

                return res.status(500).json({
                    message: "Unable to update delivery status"
                });
            }

            return res.json({
                message: "Delivery status updated successfully",
                status: result.status
            });

        } catch (error) {
            console.error(
                "Delivery status route error:",
                error.message
            );

            return res.status(500).json({
                message: "Server error while updating delivery status"
            });
        }
    }
);

app.post(
    "/location",
    authenticateToken,
    requireRole("delivery"),
    async (req, res) => {

    const { lat, lng } = req.body;

const latitude = Number(lat);
const longitude = Number(lng);

if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
) {
    return res.status(400).json({
        message: "Invalid location coordinates"
    });
}

const { error } = await supabase
    .from("locations")
    .upsert(
        {
            email: req.user.email,
            lat: latitude,
            lng: longitude
        },
        { onConflict: "email" }
    );

if (error) {
    return res.status(500).json({
        message: error.message
    });
}

res.json({
    message: "Location updated successfully"
});

});

app.get(
    "/location/:email",
    authenticateToken,
    async (req, res) => {
        try {
            const requestedEmail = req.params.email;
            const userEmail = req.user.email;
            const userRole = req.user.role;

            // Admin can view delivery locations
            if (userRole === "admin") {
                // Continue to the location lookup below
            } else if (userRole === "delivery") {
                // Delivery partners can view only their own location
                if (requestedEmail !== userEmail) {
                    return res.status(403).json({
                        message: "Access denied"
                    });
                }
            } else if (userRole === "customer") {
                // Customers can view a partner's location only
                // if that partner is assigned to their order.
                const { data: orders, error: ordersError } =
                    await supabase
                        .from("orders")
                        .select("id")
                        .eq("email", userEmail)
                        .eq("deliveryPartnerEmail", requestedEmail)
                        .eq("status", "Out for Delivery")
                        .limit(1);

                if (ordersError) {
                    return res.status(500).json({
                        message: ordersError.message
                    });
                }

                if (!orders || orders.length === 0) {
                    return res.status(403).json({
                        message: "You cannot view this location"
                    });
                }
            } else {
                return res.status(403).json({
                    message: "Access denied"
                });
            }

            const { data, error } = await supabase
                .from("locations")
                .select("email, lat, lng")
                .eq("email", requestedEmail)
                .maybeSingle();

            if (error) {
                return res.status(500).json({
                    message: error.message
                });
            }

            if (!data) {
                return res.status(404).json({
                    message: "Location not found"
                });
            }

            res.json(data);
        } catch (error) {
            console.error("Location lookup error:", error);

            res.status(500).json({
                message: "Server error"
            });
        }
    }
);
app.post(
    "/verify-otp/:id",
    authenticateToken,
    requireRole("delivery"),
    async (req, res) => {
        try {
            const orderId = req.params.id;
            const submittedOtp = req.body?.otp;

            if (
                typeof submittedOtp !== "string" ||
                !/^\d{4}$/.test(submittedOtp)
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Please enter a valid 4-digit OTP."
                });
            }

            // 1. Fetch order
            const { data: order, error: fetchError } =
                await supabase
                    .from("orders")
                    .select("*")
                    .eq("id", orderId)
                    .single();

            if (fetchError || !order) {
                return res.status(404).json({
                    success: false,
                    message: "Order not found."
                });
            }

            // 2. Verify assigned delivery partner
            if (
                order.deliveryPartnerEmail?.toLowerCase() !==
                req.user.email?.toLowerCase()
            ) {
                return res.status(403).json({
                    success: false,
                    message: "This order is not assigned to you."
                });
            }

            // 3. Prevent duplicate completion
            if (order.status === "Delivered") {
                return res.status(409).json({
                    success: false,
                    message: "This order is already delivered."
                });
            }

            if (!order.deliveryPartnerEmail) {
                return res.status(400).json({
                    success: false,
                    message: "No delivery partner assigned."
                });
            }

            // 4. Verify OTP
            if (
                typeof order.deliveryOtp !== "string" ||
                submittedOtp !== order.deliveryOtp
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid OTP."
                });
            }

            // 5. Confirm delivery partner exists
            const { data: partner, error: partnerError } =
                await supabase
                    .from("deliveryPartners")
                    .select("email")
                    .eq("email", order.deliveryPartnerEmail)
                    .single();

            if (partnerError || !partner) {
                return res.status(404).json({
                    success: false,
                    message: "Delivery partner not found."
                });
            }

            // 6. Conditionally mark order as delivered.
            // Only one concurrent request can update this status.
            const { data: updatedOrder, error: updateError } =
                await supabase
                    .from("orders")
                    .update({
    status: "Delivered",
    delivered_at: new Date().toISOString()
})
                    .eq("id", orderId)
                    .eq("status", order.status)
                    .select("id")
                    .maybeSingle();

            if (updateError) {
                console.error(
                    "Order delivery update failed:",
                    updateError.message
                );

                return res.status(500).json({
                    success: false,
                    message: "Unable to complete delivery."
                });
            }

            if (!updatedOrder) {
                return res.status(409).json({
                    success: false,
                    message: "Order status changed. Please refresh."
                });
            }

            // 7. Validate delivery earnings
            const earning = Number(order.earning || 0);

            if (!Number.isFinite(earning) || earning < 0) {
                console.error(
                    "Invalid delivery earning for order:",
                    orderId
                );

                return res.status(500).json({
                    success: false,
                    message:
                        "Delivery completed, but earnings need administrator review."
                });
            }

            // 8. Get current partner statistics
            const {
                data: currentPartner,
                error: statsFetchError
            } = await supabase
                .from("deliveryPartners")
                .select("totalDeliveries, totalEarnings")
                .eq("email", order.deliveryPartnerEmail)
                .single();

            if (statsFetchError || !currentPartner) {
                console.error(
                    "Partner statistics lookup failed:",
                    statsFetchError?.message
                );

                return res.status(500).json({
                    success: false,
                    message:
                        "Delivery completed, but partner statistics need review."
                });
            }

            // 9. Update partner statistics
            const { error: statsUpdateError } = await supabase
                .from("deliveryPartners")
                .update({
                    status: "Available",
                    totalDeliveries:
                        Number(currentPartner.totalDeliveries || 0) + 1,
                    totalEarnings:
                        Number(currentPartner.totalEarnings || 0) + earning
                })
                .eq("email", order.deliveryPartnerEmail);

            if (statsUpdateError) {
                console.error(
                    "Partner statistics update failed:",
                    statsUpdateError.message
                );

                return res.status(500).json({
                    success: false,
                    message:
                        "Delivery completed, but partner statistics need review."
                });
            }

            console.log("Order delivered:", orderId);

            return res.json({
                success: true,
                message: "Delivery completed successfully."
            });

        } catch (error) {
            console.error(
                "Verify OTP error:",
                error.message
            );

            return res.status(500).json({
                success: false,
                message: "Unable to verify delivery OTP."
            });
        }
    }
);
app.get(
    "/notifications/:email",
    authenticateToken,
    async (req, res) => {
        if (req.params.email !== req.user.email) {
    return res.status(403).json({
        message: "Access denied"
    });
}

    const { data, error } = await supabase
        .from("notifications")
        .select("*")
        .eq("email", req.params.email)
        .order("created_at", { ascending: false });

    if (error) {
        return res.status(500).json({
            message: error.message
        });
    }

    res.json(data);

});

app.put(
    "/notifications/read/:email",
    authenticateToken,
    async (req, res) => {
        if (req.params.email !== req.user.email) {
    return res.status(403).json({
        message: "Access denied"
    });
}
    const { error } = await supabase
        .from("notifications")
        .update({
            isRead: true
        })
        .eq("email", req.params.email);

    if (error) {
        return res.status(500).json({
            message: error.message
        });
    }

    res.json({
        message: "Notifications marked as read"
    });

});
app.post(
    "/admin/send-notification",
    authenticateToken,
    requireRole("admin"),
    async (req, res) => {
        try {
            const { title, message, target, email } = req.body;

            // Validate notification content
            if (
                typeof title !== "string" ||
                typeof message !== "string" ||
                !title.trim() ||
                !message.trim()
            ) {
                return res.status(400).json({
                    message: "Title and message are required"
                });
            }

            if (title.length > 100 || message.length > 1000) {
                return res.status(400).json({
                    message: "Title or message is too long"
                });
            }

            if (!["all", "specific"].includes(target)) {
                return res.status(400).json({
                    message: "Invalid notification target"
                });
            }

            let customers = [];

            // Specific customer
            if (target === "specific") {
                if (typeof email !== "string" || !email.trim()) {
                    return res.status(400).json({
                        message: "Customer email is required"
                    });
                }

                const { data: customer, error } = await supabase
                    .from("users")
                    .select("email, fcmToken")
                    .eq("email", email.trim())
                    .eq("role", "customer")
                    .maybeSingle();

                if (error) throw error;

                if (!customer) {
                    return res.status(404).json({
                        message: "Customer not found"
                    });
                }

                customers = [customer];
            }

            // All customers
            if (target === "all") {
                const { data, error } = await supabase
                    .from("users")
                    .select("email, fcmToken")
                    .eq("role", "customer");

                if (error) throw error;

                customers = data || [];
            }

            if (customers.length === 0) {
                return res.json({
                    message: "No customers found",
                    saved: 0,
                    pushSent: 0
                });
            }

            // Save notification history
            const notificationRows = customers.map(customer => ({
                email: customer.email,
                title: title.trim(),
                message: message.trim(),
                isRead: false
            }));

            const { error: insertError } = await supabase
                .from("notifications")
                .insert(notificationRows);

            if (insertError) throw insertError;

            // Send Firebase notifications
            let pushSent = 0;

            for (const customer of customers) {
                if (!customer.fcmToken) continue;

                try {
                    await sendNotification(
                        customer.fcmToken,
                        title.trim(),
                        message.trim()
                    );

                    pushSent++;
                } catch (pushError) {
                    console.error(
                        "Customer push failed:",
                        customer.email,
                        pushError.message
                    );
                }
            }

            return res.json({
                message: "Customer notification processed successfully",
                saved: notificationRows.length,
                pushSent
            });

        } catch (error) {
            console.error("Admin notification error:", error);

            return res.status(500).json({
                message: "Unable to send notification"
            });
        }
    }
);
app.post(
    "/rate-delivery/:id",
    authenticateToken,
    requireRole("customer"),
    async (req, res) => {

    const { data: order, error } = await supabase
        .from("orders")
        .select("*")
        .eq("id", req.params.id)
        .single();

    if (order.email !== req.user.email) {
    return res.status(403).json({
        message: "Access denied"
    });
}
if (order.status !== "Delivered") {
    return res.status(400).json({
        message: "You can rate only after delivery"
    });
}

    if (order.isRated) {
        return res.json({
            message: "You have already rated this delivery."
        });
    }

    const { data: partner } = await supabase
        .from("deliveryPartners")
        .select("rating")
        .eq("email", order.deliveryPartnerEmail)
        .single();

    const newRating =
        (Number(partner.rating) + Number(req.body.rating)) / 2;

    await supabase
        .from("deliveryPartners")
        .update({
            rating: newRating
        })
        .eq("email", order.deliveryPartnerEmail);

    await supabase
        .from("orders")
        .update({
            isRated: true
        })
        .eq("id", req.params.id);

    res.json({
        message: "⭐ Thank you for your rating!"
    });

});

app.get(
    "/admin-analytics",
    authenticateToken,
    requireRole("admin"),
    async (req, res) => {

    const { data: orders } = await supabase
        .from("orders")
        .select("*");

    const { data: customers } = await supabase
        .from("users")
        .select("id");

    const { data: partners } = await supabase
        .from("deliveryPartners")
        .select("id");

    let revenue = 0;
    const productSales = {};

    orders.forEach(order => {

        revenue += Number(order.grandTotal || 0);

        if(order.products){

            order.products.forEach(product => {

                if(productSales[product.name]){
                    productSales[product.name]++;
                }else{
                    productSales[product.name]=1;
                }

            });

        }

    });

    const bestSellingProducts =
        Object.entries(productSales)
        .sort((a,b)=>b[1]-a[1]);

        let pending = 0;
let preparing = 0;
let outForDelivery = 0;
let delivered = 0;

orders.forEach(order => {

    if(order.status=="Pending") pending++;

    if(order.status=="Preparing") preparing++;

    if(order.status=="Out for Delivery") outForDelivery++;

    if(order.status=="Delivered") delivered++;

});

    res.json({
        totalOrders: orders.length,
        totalRevenue: revenue,
        totalCustomers: customers.length,
        totalDeliveryPartners: partners.length,
        bestSellingProducts,
        pending,
        preparing,
        outForDelivery,
        delivered
    });

});
app.get(
    "/delivery-earnings/:email",
    authenticateToken,
    requireRole("delivery"),
    async (req, res) => {
        if (req.params.email !== req.user.email) {
    return res.status(403).json({
        message: "Access denied"
    });
}

    const { data: orders, error } = await supabase
        .from("orders")
        .select("*")
        .eq("deliveryPartnerEmail", req.params.email)
        .eq("status", "Delivered");

    if (error) {
        return res.status(500).json({
            message: error.message
        });
    }

    let totalEarnings = 0;
    let totalDeliveries = 0;
    let todayEarnings = 0;
    let monthEarnings = 0;

    const today = new Date();
    const todayDate = today.toISOString().split("T")[0];
    const currentMonth = today.getMonth();
    const currentYear = today.getFullYear();

    orders.forEach(order => {

        const earning = Number(order.earning || 0);

        totalEarnings += earning;
        totalDeliveries++;

        if (order.created_at) {

            const orderDate = new Date(order.created_at);

            if (order.created_at.startsWith(todayDate)) {
                todayEarnings += earning;
            }

            if (
                orderDate.getMonth() === currentMonth &&
                orderDate.getFullYear() === currentYear
            ) {
                monthEarnings += earning;
            }
        }

    });

    res.json({
        totalEarnings,
        totalDeliveries,
        todayEarnings,
        monthEarnings
    });

});

app.post(
    "/save-fcm-token",
    authenticateToken,
    async (req, res) => {
        try {
            const { token } = req.body;

            if (!token || typeof token !== "string") {
                return res.status(400).json({
                    message: "Invalid FCM token"
                });
            }

            const email = req.user.email;
            const role = req.user.role;

            const table = role === "delivery"
                ? "deliveryPartners"
                : "users";

            const { data, error } = await supabase
                .from(table)
                .update({ fcmToken: token })
                .eq("email", email)
                .select("email");

            if (error) {
                console.error("FCM token save error:", error);
                return res.status(500).json({
                    message: "Unable to save notification token"
                });
            }

            if (!data || data.length === 0) {
                return res.status(404).json({
                    message: "User account not found"
                });
            }

            return res.json({
                message: "FCM Token Saved"
            });

        } catch (error) {
            console.error("Save FCM error:", error);
            return res.status(500).json({
                message: "Server error"
            });
        }
    }
);

app.post(
    "/coupons",
    authenticateToken,
    requireRole("admin"),
    async (req, res) => {

    const { code, discount, type, minOrder, expiry } = req.body;

    const { data, error } = await supabase
        .from("coupons")
        .insert([{
            code,
            discount,
            type,
            minOrder,
            expiry,
            active: true
        }])
        .select();

    if (error) {
        return res.status(500).json({
            message: error.message
        });
    }

    res.json({
        message: "Coupon Added Successfully",
        coupon: data
    });

});

app.get("/coupons", async (req, res) => {

    const { data, error } = await supabase
        .from("coupons")
        .select("*")
        .order("id", { ascending: false });

    if (error) {
        return res.status(500).json({
            message: error.message
        });
    }

    res.json(data);

});

app.delete(
    "/coupons/:id",
    authenticateToken,
    requireRole("admin"),
    async (req, res) => {

    const { error } = await supabase
        .from("coupons")
        .delete()
        .eq("id", req.params.id);

    if (error) {
        return res.status(500).json({
            message: error.message
        });
    }

    res.json({
        message: "Coupon Deleted Successfully"
    });

});

async function calculateCouponDiscount(code, subtotal) {
    const couponCode = String(code || "").trim();

    if (!couponCode) {
        return { success: true, discountPaise: 0 };
    }

    if (!Number.isSafeInteger(subtotal) || subtotal < 0) {
        return { success: false, message: "Invalid subtotal" };
    }

    const { data: coupon, error } = await supabase
        .from("coupons")
        .select("*")
        .eq("code", couponCode)
        .eq("active", true)
        .maybeSingle();

    if (error) {
        console.error("Coupon lookup failed:", error.message);
        return { success: false, message: "Unable to validate coupon" };
    }

    if (!coupon) {
        return { success: false, message: "Invalid coupon" };
    }

    if (
        !coupon.expiry ||
        !Number.isFinite(Date.parse(coupon.expiry)) ||
        Date.parse(coupon.expiry) < Date.now()
    ) {
        return { success: false, message: "Coupon expired or invalid" };
    }

    const amount = subtotal / 100;
    const minOrder = Number(coupon.minOrder);
    const discount = Number(coupon.discount);

    if (
        !Number.isFinite(minOrder) || minOrder < 0 ||
        !Number.isFinite(discount) || discount < 0
    ) {
        return { success: false, message: "Invalid coupon configuration" };
    }

    if (amount < minOrder) {
        return {
            success: false,
            message: `Minimum order ₹${minOrder}`
        };
    }

    let discountRupees;

    if (coupon.type === "flat") {
        discountRupees = discount;
    } else if (["percentage", "percent", "other"].includes(
    String(coupon.type).trim().toLowerCase()
)) {
        if (discount > 100) {
            return { success: false, message: "Invalid coupon percentage" };
        }

        discountRupees = amount * discount / 100;
    } else {
        return {
            success: false,
            message: `Unsupported coupon type: ${coupon.type}`
        };
    }

    const discountPaise = Math.min(
        Math.round(discountRupees * 100),
        subtotal
    );

    return { success: true, discountPaise };
}

app.post("/validate-coupon", async (req, res) => {
    try {
        const code = String(req.body.code || "").trim();

        const amount = Number(req.body.amount);

        if (
            !code ||
            !Number.isFinite(amount) ||
            amount < 0
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid coupon details"
            });
        }

        const { data: coupon, error } = await supabase
            .from("coupons")
            .select("*")
            .eq("code", code)
            .eq("active", true)
            .maybeSingle();

        if (error) {
            console.error("Coupon lookup failed:", error.message);

            return res.status(500).json({
                success: false,
                message: "Unable to validate coupon"
            });
        }

        if (!coupon) {
            return res.status(400).json({
                success: false,
                message: "Invalid coupon"
            });
        }

        if (
            !coupon.expiry ||
            !Number.isFinite(Date.parse(coupon.expiry)) ||
            Date.parse(coupon.expiry) < Date.now()
        ) {
            return res.status(400).json({
                success: false,
                message: "Coupon expired or invalid"
            });
        }

        const minOrder = Number(coupon.minOrder);
        const couponDiscount = Number(coupon.discount);

        if (
            !Number.isFinite(minOrder) ||
            minOrder < 0 ||
            !Number.isFinite(couponDiscount) ||
            couponDiscount < 0
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid coupon configuration"
            });
        }

        if (amount < minOrder) {
            return res.status(400).json({
                success: false,
                message: `Minimum order ₹${minOrder}`
            });
        }

        let discountAmount = 0;

        if (coupon.type === "flat") {
            discountAmount = couponDiscount;
        } else if (
    ["percentage", "percent", "other"].includes(
        String(coupon.type).trim().toLowerCase()
    )
) {
            if (couponDiscount > 100) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid coupon percentage"
                });
            }

            discountAmount = amount * couponDiscount / 100;
        } else {
            return res.status(400).json({
                success: false,
                message: "Unsupported coupon type"
            });
        }

        discountAmount = Math.min(
            Math.round(discountAmount * 100) / 100,
            amount
        );

        return res.json({
            success: true,
            discount: discountAmount
        });

    } catch (error) {
        console.error("Coupon validation failed:", error.message);

        return res.status(500).json({
            success: false,
            message: "Unable to validate coupon"
        });
    }
});
app.get(
    "/users",
    authenticateToken,
    requireRole("admin"),
    async (req, res) => {

    const { data, error } = await supabase
        .from("users")
        .select("*");

    if (error) {
        return res.status(500).json({
            message: error.message
        });
    }

    res.json(data);

});

app.delete(
    "/users/:id",
    authenticateToken,
    requireRole("admin"),
    async (req, res) => {

    const {id}=req.params;

    const {error}=await supabase
    .from("users")
    .delete()
    .eq("id",id);

    if(error){
        return res.status(500).json({
            message:error.message
        });
    }

    res.json({
        message:"User Deleted Successfully"
    });

});

app.put(
    "/users/:id/block",
    authenticateToken,
    requireRole("admin"),
    async (req, res) => {

    const { id } = req.params;
    const { blocked } = req.body;

    const { error } = await supabase
        .from("users")
        .update({ blocked })
        .eq("id", id);

    if (error) {
        return res.status(500).json({
            message: error.message
        });
    }

    res.json({
        message: blocked ? "User Blocked" : "User Unblocked"
    });

});
app.put(
    "/delivery-partners/:id/block",
    authenticateToken,
    requireRole("admin"),
    async (req, res) => {
        try {
            const { id } = req.params;
            const { blocked } = req.body;

            if (typeof blocked !== "boolean") {
                return res.status(400).json({
                    message: "Invalid block status"
                });
            }

            const { data, error } = await supabase
                .from("deliveryPartners")
                .update({ blocked })
                .eq("id", id)
                .select("id, name, blocked")
                .maybeSingle();

            if (error) {
                console.error("Delivery partner block error:", error.message);
                return res.status(500).json({
                    message: "Unable to update partner account"
                });
            }

            if (!data) {
                return res.status(404).json({
                    message: "Delivery partner not found"
                });
            }

            return res.json({
                message: blocked
                    ? "Delivery Partner Blocked"
                    : "Delivery Partner Unblocked",
                partner: data
            });

        } catch (error) {
            console.error("Block route error:", error.message);
            return res.status(500).json({
                message: "Server error"
            });
        }
    }
);

app.get(
    "/users/:id",
    authenticateToken,
    async (req, res) => {
    const { id } = req.params;
    if (req.user.role !== "admin" && id !== req.user.id) {
    return res.status(403).json({
        message: "Access denied"
    });
}

    const { data, error } = await supabase
        .from("users")
        .select("*")
        .eq("id", id)
        .single();

    if (error) {
        return res.status(500).json({
            message: error.message
        });
    }

    res.json(data);

});

app.get("/settings", async (req, res) => {
    try {
        const { data, error } = await supabase
            .from("settings")
            .select("websiteName, supportEmail, supportPhone, announcement")
            .eq("id", 1)
            .single();

        if (error) {
            return res.status(500).json({
                message: error.message
            });
        }

        res.json(data);

    } catch (error) {
        res.status(500).json({
            message: "Unable to load website settings"
        });
    }
});
app.put(
    "/settings",
    authenticateToken,
    requireRole("admin"),
    async (req, res) => {
    const {
        websiteName,
        supportEmail,
        supportPhone,
        announcement
    } = req.body;

    const { error } = await supabase
        .from("settings")
        .update({
            websiteName,
            supportEmail,
            supportPhone,
            announcement
        })
        .eq("id", 1);

    if (error) {
        return res.status(500).json({
            message: error.message
        });
    }

    res.json({
        message: "Website Settings Updated Successfully"
    });

});

app.put(
    "/users/:id",
    authenticateToken,
    requireRole("customer"),
    async (req, res) => {

    try {

        const { id } = req.params;

        if (String(id) !== String(req.user.id)) {
    return res.status(403).json({
        message: "Access denied"
    });
}

        const {
            name,
            phone,
            address
        } = req.body;

        if (!name || !name.trim()) {
            return res.status(400).json({
                message: "Name is required"
            });
        }

        const { data, error } = await supabase
            .from("users")
            .update({
                name: name.trim(),
                phone: phone ? phone.trim() : null,
                address: address ? address.trim() : null
            })
            .eq("id", id)
            .select()
            .single();

        if (error) {
            console.error("Profile update error:", error);

            return res.status(500).json({
                message: error.message
            });
        }

        res.json({
            success: true,
            message: "Profile updated successfully",
            user: data
        });

    } catch (error) {

        console.error(error);

        res.status(500).json({
            message: "Server error"
        });

    }

});

app.get(
    "/my-store",
    authenticateToken,
    requireRole(["admin", "store_owner"]),
    async (req, res) => {

        console.log("MY STORE USER:", req.user);
        console.log("OWNER ID SEARCH:", req.user.id);

        const { data, error } = await supabase
            .from("stores")
            .select("*")
            .eq("owner_id", req.user.id);

        console.log("MY STORE DATA:", data);
        console.log("MY STORE ERROR:", error);

        if (error) {
            return res.status(500).json({
                message: error.message,
                details: error.details,
                hint: error.hint
            });
        }

        if (!data || data.length === 0) {
            return res.status(404).json({
                message: "Store not found",
                searchedOwnerId: req.user.id
            });
        }

        res.json(data[0]);
    }
);

app.get(
    "/my-store/products",
    authenticateToken,
    requireRole(["admin", "store_owner"]),
    async (req, res) => {

        try {

            const { data: store, error: storeError } = await supabase
                .from("stores")
                .select("id")
                .eq("owner_id", req.user.id)
                .single();

            if (storeError || !store) {
                return res.status(404).json({
                    message: "Store not found"
                });
            }

            const { data: products, error: productsError } =
                await supabase
                    .from("products")
                    .select("*")
                    .eq("store_id", store.id)
                    .order("id", { ascending: false });

            if (productsError) {
                return res.status(500).json({
                    message: productsError.message
                });
            }

            res.json(products);

        } catch (error) {

            console.error("My store products error:", error);

            res.status(500).json({
                message: error.message
            });

        }
    }
);

app.put(
    "/my-store/orders/:id",
    authenticateToken,
    requireRole("admin"),
    async (req, res) => {

        try {

            // Find the store belonging to this admin
            const { data: store, error: storeError } =
                await supabase
                    .from("stores")
                    .select("id")
                    .eq("owner_id", req.user.id)
                    .single();

            if (storeError || !store) {
                return res.status(404).json({
                    message: "Store not found"
                });
            }

            // Get the order
            const { data: order, error: orderError } =
                await supabase
                    .from("orders")
                    .select("*")
                    .eq("id", req.params.id)
                    .single();

            if (orderError || !order) {
                return res.status(404).json({
                    message: "Order not found"
                });
            }

            // Make sure this order contains a product
            // belonging to this store
            const belongsToStore =
                Array.isArray(order.products) &&
                order.products.some(product =>
                    Number(product.store_id) === Number(store.id)
                );

            if (!belongsToStore) {
                return res.status(403).json({
                    message: "You cannot manage this order"
                });
            }

            // Allowed statuses
            const allowedStatuses = [
                "Pending",
                "Preparing",
                "Out for Delivery",
                "Delivered"
            ];

            if (!allowedStatuses.includes(req.body.status)) {
                return res.status(400).json({
                    message: "Invalid order status"
                });
            }

            // Update status
            const { error: updateError } =
                await supabase
                    .from("orders")
                    .update({
    status: req.body.status,
    ...(req.body.status === "Delivered" && order.status !== "Delivered"
        ? { delivered_at: new Date().toISOString() }
        : {})
})
                    .eq("id", req.params.id);

            if (updateError) {
                return res.status(500).json({
                    message: updateError.message
                });
            }

            res.json({
                message: "Order Status Updated Successfully"
            });

        } catch (error) {

            console.error(
                "Store order status error:",
                error
            );

            res.status(500).json({
                message: error.message
            });

        }

    }
);


app.get(
    "/my-store/orders",
    authenticateToken,
    requireRole(["admin", "store_owner"]),
    async (req, res) => {

        try {

            // 1. Find the store owned by the logged-in admin
            const { data: store, error: storeError } = await supabase
                .from("stores")
                .select("id")
                .eq("owner_id", req.user.id)
                .single();

            if (storeError || !store) {
                return res.status(404).json({
                    message: "Store not found"
                });
            }

            // 2. Get all orders
            const { data: orders, error: ordersError } =
                await supabase
                    .from("orders")
                    .select("*")
                    .order("id", { ascending: false });

            if (ordersError) {
                return res.status(500).json({
                    message: ordersError.message
                });
            }

            // 3. Keep only orders containing products from this store
            const storeOrders = orders.filter(order => {

                if (!Array.isArray(order.products)) {
                    return false;
                }

                return order.products.some(product =>
                    Number(product.store_id) === Number(store.id)
                );

            });

            const ordersWithStoreTotal = storeOrders.map(order => {

    const storeProducts = order.products.filter(product =>
        Number(product.store_id) === Number(store.id)
    );

    const storeSubtotal = storeProducts.reduce((total, product) => {
        return total +
            (Number(product.price) * Number(product.quantity));
    }, 0);

    return {
        ...order,
        storeSubtotal
    };

});

res.json(ordersWithStoreTotal);

        } catch (error) {

            console.error("My store orders error:", error);

            res.status(500).json({
                message: error.message
            });

        }

    }
);
app.get(
    "/my-store/orders/:id/delivery-location",
    authenticateToken,
    requireRole(["admin", "store_owner"]),
    async (req, res) => {
        try {
            // Find the logged-in store owner's store
            const { data: store, error: storeError } = await supabase
                .from("stores")
                .select("id")
                .eq("owner_id", req.user.id)
                .maybeSingle();

            if (storeError || !store) {
                return res.status(404).json({
                    message: "Store not found"
                });
            }

            // Find the requested order
            const { data: order, error: orderError } = await supabase
                .from("orders")
                .select("id, products, deliveryPartnerEmail, status")
                .eq("id", req.params.id)
                .maybeSingle();

            if (orderError) {
                return res.status(500).json({
                    message: "Unable to retrieve order"
                });
            }

            if (!order) {
                return res.status(404).json({
                    message: "Order not found"
                });
            }

            // Confirm this order contains products from this store
            const belongsToStore =
                Array.isArray(order.products) &&
                order.products.some(product =>
                    Number(product.store_id) === Number(store.id)
                );

            if (!belongsToStore) {
                return res.status(403).json({
                    message: "You cannot access this order"
                });
            }

            if (!order.deliveryPartnerEmail) {
                return res.status(404).json({
                    message: "No delivery partner assigned yet"
                });
            }

            // Retrieve the delivery partner's latest GPS location
            const { data: location, error: locationError } =
                await supabase
                    .from("locations")
                    .select("lat, lng")
                    .ilike("email", order.deliveryPartnerEmail)
                    .maybeSingle();

            if (locationError) {
                return res.status(500).json({
                    message: "Unable to retrieve delivery location"
                });
            }

            if (!location) {
                return res.status(404).json({
                    message: "Delivery partner location is not available yet"
                });
            }

            return res.json({
                orderId: order.id,
                status: order.status,
                location
            });

        } catch (error) {
            console.error("Store delivery location error:", error);

            return res.status(500).json({
                message: "Unable to retrieve delivery location"
            });
        }
    }
);

app.get(
    "/chat/:otherEmail",
    authenticateToken,
    async (req, res) => {
        try {
            const currentEmail = String(req.user.email || "")
                .trim()
                .toLowerCase();

            const otherEmail = String(req.params.otherEmail || "")
                .trim()
                .toLowerCase();

            if (!currentEmail || !otherEmail || currentEmail === otherEmail) {
                return res.status(400).json({
                    message: "Invalid chat participants"
                });
            }

            // Only chat with a delivery partner assigned to the customer,
            // or a customer whose order is assigned to this delivery partner.
            let allowed = false;

            if (req.user.role === "customer") {
                const { data, error } = await supabase
                    .from("orders")
                    .select("id")
                    .ilike("email", currentEmail)
                    .ilike("deliveryPartnerEmail", otherEmail)
                    .eq("status", "Out for Delivery")
                    .limit(1);

                if (error) throw error;
                allowed = !!data?.length;
            } else if (req.user.role === "delivery") {
                const { data, error } = await supabase
                    .from("orders")
                    .select("id")
                    .ilike("email", otherEmail)
                    .ilike("deliveryPartnerEmail", currentEmail)
                    .eq("status", "Out for Delivery")
                    .limit(1);

                if (error) throw error;
                allowed = !!data?.length;
            }

            if (!allowed) {
                return res.status(403).json({
                    message: "No active delivery chat is available"
                });
            }

            const { data, error } = await supabase
                .from("chat")
                .select("id, sender, receiver, message, time")
                .or(
                    `and(sender.eq.${currentEmail},receiver.eq.${otherEmail}),` +
                    `and(sender.eq.${otherEmail},receiver.eq.${currentEmail})`
                )
                .order("time", { ascending: true })
                .limit(500);

            if (error) throw error;

            return res.json(data || []);
        } catch (error) {
            console.error("Load chat error:", error.message);
            return res.status(500).json({
                message: "Unable to load messages"
            });
        }
    }
);

app.post(
    "/chat",
    authenticateToken,
    async (req, res) => {
        try {
            const sender = String(req.user.email || "")
                .trim()
                .toLowerCase();

            const receiver = String(req.body.receiver || "")
                .trim()
                .toLowerCase();

            const message = String(req.body.message || "").trim();

            if (!sender || !receiver || sender === receiver) {
                return res.status(400).json({
                    message: "Invalid chat participants"
                });
            }

            if (!message || message.length > 1000) {
                return res.status(400).json({
                    message: "Message must contain 1–1000 characters"
                });
            }

            let allowed = false;

            if (req.user.role === "customer") {
                const { data, error } = await supabase
                    .from("orders")
                    .select("id")
                    .ilike("email", sender)
                    .ilike("deliveryPartnerEmail", receiver)
                    .eq("status", "Out for Delivery")
                    .limit(1);

                if (error) throw error;
                allowed = !!data?.length;
            } else if (req.user.role === "delivery") {
                const { data, error } = await supabase
                    .from("orders")
                    .select("id")
                    .ilike("email", receiver)
                    .ilike("deliveryPartnerEmail", sender)
                    .eq("status", "Out for Delivery")
                    .limit(1);

                if (error) throw error;
                allowed = !!data?.length;
            }

            if (!allowed) {
                return res.status(403).json({
                    message: "You can only message a customer or partner assigned to an active delivery"
                });
            }

            const { data, error } = await supabase
                .from("chat")
                .insert([{
                    sender,
                    receiver,
                    message
                }])
                .select("id, sender, receiver, message, time")
                .single();

            if (error) throw error;

            return res.status(201).json({
                message: "Message sent",
                chat: data
            });
        } catch (error) {
            console.error("Send chat error:", error.message);
            return res.status(500).json({
                message: "Unable to send message"
            });
        }
    }
);
app.post("/forgot-password", async (req, res) => {
    try {
        const email = String(req.body.email || "")
            .trim()
            .toLowerCase();

        if (!email) {
            return res.status(400).json({
                message: "Please enter your email."
            });
        }
        // Temporary Resend testing restriction
if (
    !process.env.EMAIL_USER ||
    email !== process.env.EMAIL_USER.trim().toLowerCase()
) {
    return res.json({
        message: "If an account exists, password reset instructions will be sent."
    });
}

        // Find the account in the correct table
        let account = null;
        let accountType = null;

        const { data: user, error: userError } = await supabase
            .from("users")
            .select("id, email")
            .eq("email", email)
            .maybeSingle();

        if (userError) throw userError;

        if (user) {
            account = user;
            accountType = "users";
        } else {
            const { data: partner, error: partnerError } =
                await supabase
                    .from("deliveryPartners")
                    .select("id, email")
                    .eq("email", email)
                    .maybeSingle();

            if (partnerError) throw partnerError;

            if (partner) {
                account = partner;
                accountType = "deliveryPartners";
            } else {
                const { data: admin, error: adminError } =
                    await supabase
                        .from("admins")
                        .select("id, email")
                        .eq("email", email)
                        .maybeSingle();

                if (adminError) throw adminError;

                if (admin) {
                    account = admin;
                    accountType = "admins";
                }
            }
        }

        // Always return the same message to protect account privacy
        const genericMessage =
            "If an account exists, password reset instructions will be sent.";

        if (!account) {
            return res.json({ message: genericMessage });
        }

        // Generate a secure random token
        const resetToken = crypto.randomBytes(32).toString("hex");

        const tokenHash = crypto
            .createHash("sha256")
            .update(resetToken)
            .digest("hex");

        // Expire old unused reset links for this account
        const { error: deleteError } = await supabase
            .from("password_resets")
            .delete()
            .eq("email", email)
            .eq("account_type", accountType);

        if (deleteError) throw deleteError;

        // Save only the hashed token
        const { error: insertError } = await supabase
            .from("password_resets")
            .insert({
                email: email,
                token_hash: tokenHash,
                account_type: accountType,
                expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString()
            });

        if (insertError) throw insertError;

        const resetLink =
            "https://hyperlocal-delivery.vercel.app/reset-password.html?token=" +
            resetToken;

        const { error: emailError } = await resend.emails.send({
            from: "HyperLocal <onboarding@resend.dev>",
             to: process.env.EMAIL_USER,
            subject: "HyperLocal Password Reset",
            html: `
                <h2>Reset your HyperLocal password</h2>
                <p>Click below to choose a new password.</p>
                <p><a href="${resetLink}">Reset Password</a></p>
                <p>This link expires in 15 minutes.</p>
                <p>If you did not request this, ignore this email.</p>
            `
        });

        if (emailError) {
            console.error("Reset email error:", emailError);
            return res.status(500).json({
                message: "Unable to send reset email right now."
            });
        }

        return res.json({ message: genericMessage });

    } catch (error) {
        console.error("Forgot password error:", error);
        return res.status(500).json({
            message: "Something went wrong. Please try again."
        });
    }
});

app.post("/reset-password", async (req, res) => {
    try {
        const { token, password } = req.body;

        if (
            typeof token !== "string" ||
            !/^[a-f0-9]{64}$/i.test(token) ||
            typeof password !== "string" ||
            password.length < 8 ||
            Buffer.byteLength(password, "utf8") > 72
        ) {
            return res.status(400).json({
                message: "Enter a valid reset token and password (8–72 characters)."
            });
        }

        const tokenHash = crypto
            .createHash("sha256")
            .update(token)
            .digest("hex");

        // Find valid reset token
        const { data: reset, error: findError } = await supabase
            .from("password_resets")
            .select("*")
            .eq("token_hash", tokenHash)
            .eq("used", false)
            .gt("expires_at", new Date().toISOString())
            .maybeSingle();

        if (findError) throw findError;

        if (!reset) {
            return res.status(400).json({
                message: "Reset link is invalid or expired. Request a new link."
            });
        }

        // Only allow the three approved account tables
        const allowedTables = [
            "users",
            "deliveryPartners",
            "admins"
        ];

        if (!allowedTables.includes(reset.account_type)) {
            return res.status(400).json({
                message: "Invalid reset request."
            });
        }

        // Claim the token first to prevent concurrent reuse
        const { data: claimedToken, error: claimError } = await supabase
            .from("password_resets")
            .update({ used: true })
            .eq("id", reset.id)
            .eq("used", false)
            .gt("expires_at", new Date().toISOString())
            .select("id")
            .maybeSingle();

        if (claimError) throw claimError;

        if (!claimedToken) {
            return res.status(400).json({
                message: "This reset link has already been used or expired."
            });
        }

        // Hash the new password
        const hashedPassword = await bcrypt.hash(password, 12);

        // Update the correct account
        const { data: updatedAccount, error: updateError } = await supabase
            .from(reset.account_type)
            .update({ password: hashedPassword })
            .eq("email", reset.email)
            .select("id")
            .maybeSingle();

        if (updateError) throw updateError;

        if (!updatedAccount) {
            console.error("Password reset account not found.");
            return res.status(400).json({
                message: "Unable to find the account. Request a new reset link."
            });
        }

        // Delete other reset requests for this account
        const { error: cleanupError } = await supabase
            .from("password_resets")
            .delete()
            .eq("email", reset.email)
            .eq("account_type", reset.account_type);

        if (cleanupError) {
            console.error("Reset cleanup error:", cleanupError);
        }

        return res.json({
            message: "Password updated successfully. You can now log in."
        });

    } catch (error) {
        console.error("Reset password error:", error);

        return res.status(500).json({
            message: "Unable to reset password. Please try again."
        });
    }
});

app.post(
    "/returns",
    authenticateToken,
    requireRole("customer"),
    async (req, res) => {
        try {
            const {
                orderId,
                productId,
                quantity,
                reason,
                description
            } = req.body;

            // 1. Validate request details
            const validOrderId =
                (typeof orderId === "string" && /^\d+$/.test(orderId)) ||
                (Number.isSafeInteger(orderId) && orderId > 0);

            const validProductId =
                Number.isSafeInteger(Number(productId)) &&
                Number(productId) > 0;

            const requestedQuantity = Number(quantity);

            if (
                !validOrderId ||
                !validProductId ||
                !Number.isSafeInteger(requestedQuantity) ||
                requestedQuantity < 1 ||
                requestedQuantity > 100
            ) {
                return res.status(400).json({
                    message: "Invalid order, product or quantity"
                });
            }

            if (
                typeof reason !== "string" ||
                !reason.trim() ||
                reason.trim().length > 200
            ) {
                return res.status(400).json({
                    message: "Please provide a valid return reason"
                });
            }

            const cleanDescription =
                typeof description === "string"
                    ? description.trim()
                    : "";

            if (cleanDescription.length > 2000) {
                return res.status(400).json({
                    message: "Description is too long"
                });
            }

            // 2. Fetch the order
            const { data: order, error: orderError } = await supabase
                .from("orders")
                .select("id, email, status, delivered_at, products")
                .eq("id", orderId)
                .maybeSingle();

            if (orderError) {
                console.error("Return order lookup failed:", orderError.message);

                return res.status(500).json({
                    message: "Unable to verify order"
                });
            }

            if (!order) {
                return res.status(404).json({
                    message: "Order not found"
                });
            }

            // 3. Verify customer ownership
            if (
                order.email?.toLowerCase() !==
                req.user.email?.toLowerCase()
            ) {
                return res.status(403).json({
                    message: "You cannot request a return for this order"
                });
            }

            // 4. Only delivered orders qualify
            if (order.status !== "Delivered") {
                return res.status(400).json({
                    message: "Only delivered orders can be returned"
                });
            }

            // 5. Verify delivery timestamp
            if (!order.delivered_at) {
                return res.status(400).json({
                    message:
                        "Delivery date is unavailable for this order. Please contact support."
                });
            }

            const deliveredAt = new Date(order.delivered_at);
            const now = Date.now();
            const fiveDays = 5 * 24 * 60 * 60 * 1000;

            if (
                Number.isNaN(deliveredAt.getTime()) ||
                deliveredAt.getTime() > now
            ) {
                return res.status(400).json({
                    message: "Invalid delivery date"
                });
            }

            if (now - deliveredAt.getTime() > fiveDays) {
                return res.status(400).json({
                    message: "The 5-day return period has expired"
                });
            }

            // 6. Find the purchased product in the saved order
            const orderProducts = Array.isArray(order.products)
                ? order.products
                : [];

            const purchasedProduct = orderProducts.find(
                item => Number(item.id) === Number(productId)
            );

            if (!purchasedProduct) {
                return res.status(400).json({
                    message: "This product is not part of your order"
                });
            }

            // 7. Check return eligibility saved at purchase time
            if (purchasedProduct.is_returnable !== true) {
                return res.status(400).json({
                    message: "This product is not eligible for returns"
                });
            }

            const purchasedQuantity = Number(purchasedProduct.quantity);

            if (
                !Number.isSafeInteger(purchasedQuantity) ||
                purchasedQuantity < 1 ||
                requestedQuantity > purchasedQuantity
            ) {
                return res.status(400).json({
                    message: "Return quantity exceeds purchased quantity"
                });
            }

            // 8. Save the return request
            const { data: returnRequest, error: returnError } =
                await supabase
                    .from("order_returns")
                    .insert({
                        order_id: order.id,
                        customer_email: req.user.email,
                        product_id: Number(productId),
                        product_name: purchasedProduct.name,
                        quantity: requestedQuantity,
                        reason: reason.trim(),
                        description: cleanDescription || null,
                        status: "Pending"
                    })
                    .select()
                    .single();

            if (returnError) {
                if (returnError.code === "23505") {
                    return res.status(409).json({
                        message:
                            "A return request already exists for this product in this order"
                    });
                }

                console.error(
                    "Return request creation failed:",
                    returnError.message
                );

                return res.status(500).json({
                    message: "Unable to create return request"
                });
            }

            return res.status(201).json({
                message: "Return request submitted successfully",
                returnRequest
            });

        } catch (error) {
            console.error("Return request error:", error.message);

            return res.status(500).json({
                message: "Unable to submit return request"
            });
        }
    }
);

app.get(
    "/my-returns",
    authenticateToken,
    requireRole("customer"),
    async (req, res) => {
        try {
            const { data, error } = await supabase
                .from("order_returns")
                .select("*")
                .eq("customer_email", req.user.email)
                .order("created_at", { ascending: false });

            if (error) {
                console.error("Customer returns lookup failed:", error.message);

                return res.status(500).json({
                    message: "Unable to load your return requests"
                });
            }

            return res.json(data || []);

        } catch (error) {
            console.error("My returns error:", error.message);

            return res.status(500).json({
                message: "Unable to load return requests"
            });
        }
    }
);

app.get(
    "/returns",
    authenticateToken,
    requireRole("admin"),
    async (req, res) => {
        try {
            const { data, error } = await supabase
                .from("order_returns")
                .select("*")
                .order("created_at", { ascending: false });

            if (error) {
                console.error("Fetch returns error:", error.message);
                return res.status(500).json({
                    message: "Unable to load return requests"
                });
            }

            return res.json(data || []);

        } catch (error) {
            console.error("Returns error:", error.message);
            return res.status(500).json({
                message: "Server error"
            });
        }
    }
);

app.put(
    "/returns/:id",
    authenticateToken,
    requireRole("admin"),
    async (req, res) => {
        try {
            const { status, admin_note } = req.body;

            if (!["Approved", "Rejected"].includes(status)) {
                return res.status(400).json({
                    message: "Status must be Approved or Rejected"
                });
            }

            if (
                admin_note !== undefined &&
                (
                    typeof admin_note !== "string" ||
                    admin_note.trim().length > 1000
                )
            ) {
                return res.status(400).json({
                    message: "Invalid admin note"
                });
            }

            const { data: existingReturn, error: fetchError } =
                await supabase
                    .from("order_returns")
                    .select("id, status")
                    .eq("id", req.params.id)
                    .maybeSingle();

            if (fetchError) {
                console.error("Return lookup error:", fetchError.message);
                return res.status(500).json({
                    message: "Unable to retrieve return request"
                });
            }

            if (!existingReturn) {
                return res.status(404).json({
                    message: "Return request not found"
                });
            }

            if (existingReturn.status !== "Pending") {
                return res.status(409).json({
                    message: "This return request has already been reviewed"
                });
            }

            const updates = {
                status,
                updated_at: new Date().toISOString()
            };

            if (admin_note !== undefined) {
                updates.admin_note = admin_note.trim() || null;
            }

            const { data, error } = await supabase
                .from("order_returns")
                .update(updates)
                .eq("id", req.params.id)
                .eq("status", "Pending")
                .select()
                .maybeSingle();

            if (error) {
                console.error("Return update error:", error.message);
                return res.status(500).json({
                    message: "Unable to update return request"
                });
            }

            if (!data) {
                return res.status(409).json({
                    message: "Return request was already updated"
                });
            }

            return res.json({
                message: "Return request " + status.toLowerCase() + " successfully",
                returnRequest: data
            });

        } catch (error) {
            console.error("Return review error:", error.message);
            return res.status(500).json({
                message: "Unable to review return request"
            });
        }
    }
);

app.put(
    "/returns/:id/schedule-pickup",
    authenticateToken,
    requireRole("admin"),
    async (req, res) => {
        try {
            const {
                pickup_method,
                delivery_partner_email,
                pickup_note
            } = req.body;

            if (
                !["delivery_partner", "store_owner"].includes(pickup_method)
            ) {
                return res.status(400).json({
                    message: "Invalid pickup method"
                });
            }

            if (
                pickup_note !== undefined &&
                (
                    typeof pickup_note !== "string" ||
                    pickup_note.trim().length > 1000
                )
            ) {
                return res.status(400).json({
                    message: "Invalid pickup note"
                });
            }

            const { data: returnRequest, error: returnError } =
                await supabase
                    .from("order_returns")
                    .select("id, order_id, product_id, status")
                    .eq("id", req.params.id)
                    .maybeSingle();

            if (returnError) {
                console.error(returnError.message);
                return res.status(500).json({
                    message: "Unable to retrieve return request"
                });
            }

            if (!returnRequest) {
                return res.status(404).json({
                    message: "Return request not found"
                });
            }

            if (returnRequest.status !== "Approved") {
                return res.status(409).json({
                    message: "Only approved returns can be scheduled"
                });
            }

            const cleanNote =
                typeof pickup_note === "string"
                    ? pickup_note.trim() || null
                    : null;

            // DELIVERY PARTNER PICKUP
            if (pickup_method === "delivery_partner") {
                if (
                    typeof delivery_partner_email !== "string" ||
                    !delivery_partner_email.trim()
                ) {
                    return res.status(400).json({
                        message: "Delivery partner email is required"
                    });
                }

                const partnerEmail =
                    delivery_partner_email.trim().toLowerCase();

                const { data: result, error: assignmentError } =
                    await supabase.rpc("assign_delivery_job", {
                        p_job_type: "return",
                        p_job_id: returnRequest.id,
                        p_partner_email: partnerEmail,
                        p_pickup_note: cleanNote
                    });

                if (assignmentError) {
                    console.error(
                        "Return pickup assignment error:",
                        assignmentError.message
                    );

                    const message = assignmentError.message || "";

                    if (
                        message.includes("not found")
                    ) {
                        return res.status(404).json({
                            message: "Delivery partner not found"
                        });
                    }

                    if (
                        message.includes("not available") ||
                        message.includes("active job") ||
                        message.includes("already") ||
                        message.includes("not approved")
                    ) {
                        return res.status(409).json({
                            message: message
                        });
                    }

                    return res.status(500).json({
                        message: "Unable to assign return pickup"
                    });
                }

                const { data: updatedReturn, error: fetchError } =
                    await supabase
                        .from("order_returns")
                        .select("*")
                        .eq("id", returnRequest.id)
                        .single();

                if (fetchError) {
                    console.error(fetchError.message);
                    return res.status(500).json({
                        message: "Pickup was assigned, but details could not be retrieved"
                    });
                }

                return res.json({
                    message: "Return pickup scheduled successfully",
                    returnRequest: updatedReturn,
                    assignment: result
                });
            }

            // STORE OWNER PICKUP — existing flow preserved
            const { data: order, error: orderError } =
                await supabase
                    .from("orders")
                    .select("products")
                    .eq("id", returnRequest.order_id)
                    .maybeSingle();

            if (orderError || !order) {
                console.error(orderError?.message);
                return res.status(500).json({
                    message: "Unable to find original order"
                });
            }

            const purchasedProduct = (order.products || []).find(
                item =>
                    Number(item.id) === Number(returnRequest.product_id)
            );

            if (!purchasedProduct?.store_id) {
                return res.status(400).json({
                    message: "Store information unavailable"
                });
            }

            const { data: store, error: storeError } =
                await supabase
                    .from("stores")
                    .select("id, owner_id, store_name")
                    .eq("id", purchasedProduct.store_id)
                    .maybeSingle();

            if (storeError || !store) {
                console.error(storeError?.message);
                return res.status(500).json({
                    message: "Unable to find product store"
                });
            }

            const { data: owner, error: ownerError } =
                await supabase
                    .from("users")
                    .select("email")
                    .eq("id", store.owner_id)
                    .maybeSingle();

            if (ownerError || !owner?.email) {
                console.error(ownerError?.message);
                return res.status(500).json({
                    message: "Unable to identify store owner"
                });
            }

            const { data: updatedReturn, error: updateError } =
                await supabase
                    .from("order_returns")
                    .update({
                        pickup_method: "store_owner",
                        pickup_assigned_name: store.store_name,
                        pickup_assigned_email: owner.email,
                        pickup_scheduled_at: new Date().toISOString(),
                        pickup_note: cleanNote,
                        status: "Pickup Scheduled",
                        updated_at: new Date().toISOString()
                    })
                    .eq("id", returnRequest.id)
                    .eq("status", "Approved")
                    .select()
                    .maybeSingle();

            if (updateError) {
                console.error(updateError.message);
                return res.status(500).json({
                    message: "Unable to schedule pickup"
                });
            }

            if (!updatedReturn) {
                return res.status(409).json({
                    message: "Return request was already updated"
                });
            }

            return res.json({
                message: "Store owner pickup scheduled successfully",
                returnRequest: updatedReturn
            });

        } catch (error) {
            console.error("Schedule pickup error:", error.message);

            return res.status(500).json({
                message: "Unable to schedule return pickup"
            });
        }
    }
);

app.get(
    "/delivery/my-return-pickups",
    authenticateToken,
    requireRole("delivery"),
    async (req, res) => {
        try {
            const { data: returns, error } = await supabase
                .from("order_returns")
                .select("*")
                .ilike("pickup_assigned_email", req.user.email)
                .eq("pickup_method", "delivery_partner")
                .in("status", ["Pickup Scheduled", "Picked Up"])
                .order("pickup_scheduled_at", {
                    ascending: false
                });

            if (error) {
                console.error(
                    "Delivery return pickups error:",
                    error.message
                );

                return res.status(500).json({
                    message: "Unable to load return pickups"
                });
            }

            if (!returns || returns.length === 0) {
                return res.json([]);
            }

            const orderIds = [
                ...new Set(
                    returns
                        .map(item => item.order_id)
                        .filter(id => id !== null && id !== undefined)
                )
            ];

            const { data: orders, error: ordersError } = await supabase
                .from("orders")
                .select("id, customerName, phone, address, email")
                .in("id", orderIds);

            if (ordersError) {
                console.error(
                    "Return pickup customer details error:",
                    ordersError.message
                );

                return res.status(500).json({
                    message: "Unable to load customer details"
                });
            }

            const orderMap = new Map(
                (orders || []).map(order => [
                    String(order.id),
                    order
                ])
            );

            const result = returns.map(item => {
                const order = orderMap.get(
                    String(item.order_id)
                );

                return {
                    ...item,
                    customer_name: order?.customerName || "",
                    customer_phone: order?.phone || "",
                    customer_address: order?.address || "",
                    customer_email: order?.email || item.customer_email || ""
                };
            });

            return res.json(result);

        } catch (error) {
            console.error(
                "Server error loading return pickups:",
                error.message
            );

            return res.status(500).json({
                message: "Server error loading return pickups"
            });
        }
    }
);

app.put(
    "/delivery/return-pickups/:id/picked-up",
    authenticateToken,
    requireRole("delivery"),
    async (req, res) => {
        try {
            const { data: updatedReturn, error } =
                await supabase
                    .from("order_returns")
                    .update({
                        status: "Picked Up",
                        picked_up_at: new Date().toISOString(),
                        updated_at: new Date().toISOString()
                    })
                    .eq("id", req.params.id)
                    .eq("pickup_method", "delivery_partner")
                    .ilike("pickup_assigned_email", req.user.email)
                    .eq("status", "Pickup Scheduled")
                    .select()
                    .maybeSingle();

            if (error) {
                console.error(
                    "Return pickup update failed:",
                    error.message
                );

                return res.status(500).json({
                    message: "Unable to update pickup status"
                });
            }

            if (!updatedReturn) {
                return res.status(404).json({
                    message:
                        "Assigned pickup not found or already updated"
                });
            }

            return res.json({
                message: "Return product picked up successfully",
                returnRequest: updatedReturn
            });

        } catch (error) {
            console.error(
                "Picked up route error:",
                error.message
            );

            return res.status(500).json({
                message: "Unable to update return pickup"
            });
        }
    }
);

app.get(
    "/store/my-return-pickups",
    authenticateToken,
    requireRole("store_owner"),
    async (req, res) => {
        try {
            // 1. Find this store owner's store
            const { data: store, error: storeError } =
                await supabase
                    .from("stores")
                    .select("id")
                    .eq("owner_id", req.user.id)
                    .maybeSingle();

            if (storeError) {
                console.error(storeError.message);

                return res.status(500).json({
                    message: "Unable to find your store"
                });
            }

            if (!store) {
                return res.status(404).json({
                    message: "Store not found"
                });
            }

            // 2. Get return pickups for both pickup methods
            const { data: returns, error: returnsError } =
                await supabase
                    .from("order_returns")
                    .select("*")
                    .in("pickup_method", [
                        "store_owner",
                        "delivery_partner"
                    ])
                    .in("status", [
                        "Pickup Scheduled",
                        "Picked Up"
                    ])
                    .order("pickup_scheduled_at", {
                        ascending: false
                    });

            if (returnsError) {
                console.error(returnsError.message);

                return res.status(500).json({
                    message: "Unable to load return pickups"
                });
            }

            // 3. Verify each return belongs to this store
            const verifiedReturns = [];

            for (const returnItem of returns || []) {

                // Delivery partner pickups appear only after collection
                if (
                    returnItem.pickup_method === "delivery_partner" &&
                    returnItem.status !== "Picked Up"
                ) {
                    continue;
                }

                const { data: order, error: orderError } =
                    await supabase
                        .from("orders")
                        .select("products")
                        .eq("id", returnItem.order_id)
                        .maybeSingle();

                if (orderError) {
                    console.error(orderError.message);

                    return res.status(500).json({
                        message: "Unable to verify return products"
                    });
                }

                const product = (order?.products || []).find(
                    item =>
                        Number(item.id) === Number(returnItem.product_id)
                );

                if (
                    product &&
                    Number(product.store_id) === Number(store.id)
                ) {
                    verifiedReturns.push(returnItem);
                }
            }

            return res.json(verifiedReturns);

        } catch (error) {
            console.error(
                "Store return pickups error:",
                error.message
            );

            return res.status(500).json({
                message: "Unable to load store return pickups"
            });
        }
    }
);

app.put(
    "/store/return-pickups/:id/received",
    authenticateToken,
    requireRole("store_owner"),
    async (req, res) => {
        try {
            // 1. Find logged-in store owner's store
            const { data: store, error: storeError } =
                await supabase
                    .from("stores")
                    .select("id")
                    .eq("owner_id", req.user.id)
                    .maybeSingle();

            if (storeError || !store) {
                console.error(storeError?.message);

                return res.status(storeError ? 500 : 404).json({
                    message: "Unable to find your store"
                });
            }

            // 2. Confirm receipt and handle partner availability atomically
            const { data: result, error: confirmError } =
                await supabase.rpc("confirm_return_received", {
                    p_return_id: req.params.id,
                    p_store_id: store.id,
                    p_owner_email: req.user.email
                });

            if (confirmError) {
                console.error(
                    "Return receipt confirmation error:",
                    confirmError.message
                );

                const message = confirmError.message || "";

                if (
                    message.includes("not found")
                ) {
                    return res.status(404).json({
                        message: message
                    });
                }

                if (
                    message.includes("not ready") ||
                    message.includes("not assigned") ||
                    message.includes("does not belong") ||
                    message.includes("Invalid pickup")
                ) {
                    return res.status(409).json({
                        message: message
                    });
                }

                return res.status(500).json({
                    message: "Unable to confirm returned product"
                });
            }

            // 3. Retrieve updated return request
            const { data: updatedReturn, error: fetchError } =
                await supabase
                    .from("order_returns")
                    .select("*")
                    .eq("id", req.params.id)
                    .single();

            if (fetchError) {
                console.error(fetchError.message);

                return res.status(500).json({
                    message: "Return received, but details could not be retrieved"
                });
            }

            return res.json({
                message: "Returned product received successfully",
                returnRequest: updatedReturn,
                result
            });

        } catch (error) {
            console.error(
                "Store receipt error:",
                error.message
            );

            return res.status(500).json({
                message: "Unable to confirm return receipt"
            });
        }
    }
);

app.put(
    "/returns/:id/refund",
    authenticateToken,
    requireRole("admin"),
    async (req, res) => {
        let returnId;

        try {
            returnId = Number(req.params.id);

            if (!Number.isSafeInteger(returnId) || returnId <= 0) {
                return res.status(400).json({
                    message: "Invalid return ID"
                });
            }

            // 1. Load the return request
            const { data: returnItem, error: returnError } =
                await supabase
                    .from("order_returns")
                    .select("*")
                    .eq("id", returnId)
                    .maybeSingle();

            if (returnError) {
                console.error(returnError.message);
                return res.status(500).json({
                    message: "Unable to load return request"
                });
            }

            if (!returnItem) {
                return res.status(404).json({
                    message: "Return request not found"
                });
            }

            if (returnItem.status !== "Returned") {
                return res.status(400).json({
                    message: "Store must receive the returned product before refund"
                });
            }

            if (returnItem.refund_status !== "Not Started") {
                return res.status(409).json({
                    message: "Refund has already been started or processed",
                    refund_status: returnItem.refund_status,
                    refund_id: returnItem.razorpay_refund_id || null
                });
            }

            // 2. Load the original order
            const { data: order, error: orderError } =
                await supabase
                    .from("orders")
                    .select("products, subtotal, gst, discount, grandTotal, razorpay_payment_id, payment_verified")
                    .eq("id", returnItem.order_id)
                    .maybeSingle();

            if (orderError || !order) {
                console.error(orderError?.message);

                return res.status(404).json({
                    message: "Original order not found"
                });
            }

            if (
                order.payment_verified !== true ||
                !order.razorpay_payment_id
            ) {
                return res.status(400).json({
                    message: "Only verified online Razorpay payments can be refunded automatically"
                });
            }

            // 3. Find the purchased product snapshot
            const purchasedProduct = (order.products || []).find(
                product =>
                    String(product.id) === String(returnItem.product_id)
            );

            if (!purchasedProduct) {
                return res.status(400).json({
                    message: "Product not found in original order"
                });
            }

            if (purchasedProduct.is_returnable !== true) {
                return res.status(400).json({
                    message: "This product was not marked as returnable"
                });
            }

            const pricePaise = Math.round(
                Number(purchasedProduct.price) * 100
            );

            const purchasedQuantity = Number(purchasedProduct.quantity);
            const returnedQuantity = Number(returnItem.quantity);
            const subtotalPaise = Math.round(Number(order.subtotal) * 100);
            const gstPaise = Math.round(Number(order.gst || 0) * 100);
            const discountPaise = Math.round(Number(order.discount || 0) * 100);

            if (
                !Number.isSafeInteger(pricePaise) ||
                pricePaise <= 0 ||
                !Number.isSafeInteger(purchasedQuantity) ||
                purchasedQuantity <= 0 ||
                !Number.isSafeInteger(returnedQuantity) ||
                returnedQuantity <= 0 ||
                returnedQuantity > purchasedQuantity ||
                !Number.isSafeInteger(subtotalPaise) ||
                subtotalPaise <= 0 ||
                !Number.isSafeInteger(gstPaise) ||
                !Number.isSafeInteger(discountPaise)
            ) {
                return res.status(400).json({
                    message: "Invalid original order pricing or return quantity"
                });
            }

            // 4. Calculate the returned product amount in paise
            const returnedProductPaise =
                pricePaise * returnedQuantity;

            // Allocate GST and coupon discount proportionally
            const allocatedGstPaise = Math.round(
                gstPaise * returnedProductPaise / subtotalPaise
            );

            const allocatedDiscountPaise = Math.round(
                discountPaise * returnedProductPaise / subtotalPaise
            );

            const refundPaise =
                returnedProductPaise +
                allocatedGstPaise -
                allocatedDiscountPaise;

            if (
                !Number.isSafeInteger(refundPaise) ||
                refundPaise <= 0
            ) {
                return res.status(400).json({
                    message: "Calculated refund amount is invalid"
                });
            }

            // 5. Verify the original Razorpay payment is captured
            const payment = await razorpay.payments.fetch(
                order.razorpay_payment_id
            );

            if (
                payment.id !== order.razorpay_payment_id ||
                payment.status !== "captured" ||
                payment.captured !== true ||
                payment.currency !== "INR" ||
                payment.amount_refunded + refundPaise > payment.amount
            ) {
                return res.status(400).json({
                    message: "Original payment is not eligible for this refund"
                });
            }

            // 6. Atomically claim this return's refund
            // Only one admin request can change Not Started to Processing.
            const { data: claimedReturn, error: claimError } =
                await supabase
                    .from("order_returns")
                    .update({
                        refund_status: "Processing",
                        refund_amount: refundPaise / 100
                    })
                    .eq("id", returnId)
                    .eq("status", "Returned")
                    .eq("refund_status", "Not Started")
                    .is("razorpay_refund_id", null)
                    .select("id")
                    .maybeSingle();

            if (claimError) {
                console.error(claimError.message);

                return res.status(500).json({
                    message: "Unable to reserve refund request"
                });
            }

            if (!claimedReturn) {
                return res.status(409).json({
                    message: "Refund is already being processed. Do not retry."
                });
            }

            // 7. Create the Razorpay refund
            // Do not automatically retry if this API call fails:
            // the request may have reached Razorpay even if a timeout occurred.
            let razorpayRefund;

            try {
                razorpayRefund = await razorpay.payments.refund(
                    order.razorpay_payment_id,
                    {
                        amount: refundPaise,
                        speed: "normal",
                        receipt: `return_${returnId}`,
                        notes: {
                            return_id: String(returnId),
                            order_id: String(returnItem.order_id)
                        }
                    }
                );
            } catch (refundError) {
                console.error(
                    "Razorpay refund request needs verification:",
                    refundError.message
                );

                return res.status(202).json({
                    message: "Refund request needs verification in Razorpay. Do not retry this return yet.",
                    refund_status: "Processing"
                });
            }

            // 8. Save Razorpay refund details
            const finalRefundStatus =
                razorpayRefund.status === "processed"
                    ? "Completed"
                    : razorpayRefund.status === "failed"
                        ? "Failed"
                        : "Processing";

            const { error: saveError } = await supabase
                .from("order_returns")
                .update({
                    razorpay_refund_id: razorpayRefund.id,
                    refund_status: finalRefundStatus,
                    refund_amount: refundPaise / 100
                })
                .eq("id", returnId)
                .eq("refund_status", "Processing");

            if (saveError) {
                console.error(
                    "Refund created but database update failed:",
                    saveError.message,
                    razorpayRefund.id
                );

                return res.status(202).json({
                    message: "Razorpay received the refund. Database status needs reconciliation. Do not retry.",
                    razorpay_refund_id: razorpayRefund.id
                });
            }

            return res.json({
                message: "Refund request submitted successfully",
                refund_id: razorpayRefund.id,
                refund_status: finalRefundStatus,
                refund_amount: refundPaise / 100
            });

        } catch (error) {
            console.error("Refund endpoint error:", error.message);

            return res.status(500).json({
                message: "Unable to process refund"
            });
        }
    }
);
app.listen(5000, () => {
    console.log("Server running on port 5000");
});