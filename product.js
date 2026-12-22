const API = "https://hyperlocal-backend-84rs.onrender.com";

let product = null;
let productImages = [];
let currentImageIndex = 0;

const container = document.getElementById("productDetails");

// LOAD PRODUCT
async function initializeProduct() {
    try {
        const params = new URLSearchParams(window.location.search);
        const sharedProductId = params.get("id");

        if (sharedProductId) {
            const response = await fetch(
                API + "/products/" + encodeURIComponent(sharedProductId)
            );

            if (!response.ok) {
                throw new Error("Product not found");
            }

            product = await response.json();

        } else {
            product = JSON.parse(
                localStorage.getItem("selectedProduct") || "null"
            );
        }

        if (!product || !product.id) {
            throw new Error("Product not found");
        }

        localStorage.setItem(
            "selectedProduct",
            JSON.stringify(product)
        );

        productImages = product.images?.length
            ? product.images.filter(Boolean)
            : [product.image].filter(Boolean);

        currentImageIndex = 0;

        renderProductDetails();

        await Promise.all([
            loadRelatedProducts(),
            loadReviews()
        ]);

    } catch (error) {
        console.error("Product loading error:", error);

        container.innerHTML =
            "<p>Product not found. Please return to the homepage.</p>";
    }
}

// DISPLAY PRODUCT
function renderProductDetails() {

    container.innerHTML = `
        <div class="card">

            <div class="detail-image-slider">

                <button type="button"
                    onclick="changeProductImage(-1)">
                    ❮
                </button>

                <img
                    id="detailProductImage"
                    src="${productImages[0] || ''}"
                    width="250"
                    height="250"
                    alt="Product image"
                >

                <button type="button"
                    onclick="changeProductImage(1)">
                    ❯
                </button>

            </div>

            <div id="detailImageDots">
                ${productImages.map((img, index) => `
                    <span
                        onclick="showProductImage(${index})"
                        style="cursor:pointer; margin:5px;"
                    >${index === 0 ? "●" : "○"}</span>
                `).join("")}
            </div>

            <h2>${product.name}</h2>

            <h3>₹${product.price}</h3>

            <p>Category: ${product.category}</p>

            <button onclick="shareProduct()" class="share-btn">
    <svg width="18" height="18" viewBox="0 0 24 24"
         fill="none" stroke="currentColor"
         stroke-width="2" stroke-linecap="round"
         stroke-linejoin="round">
        <circle cx="18" cy="5" r="3"/>
        <circle cx="6" cy="12" r="3"/>
        <circle cx="18" cy="19" r="3"/>
        <path d="m8.7 10.7 6.6-4.4M8.7 13.3l6.6 4.4"/>
    </svg>
    Share
</button>

        </div>
    `;
}

// IMAGE SLIDER
function showProductImage(index) {

    if (!productImages.length) return;

    currentImageIndex = index;

    document.getElementById("detailProductImage").src =
        productImages[currentImageIndex];

    document.querySelectorAll("#detailImageDots span")
        .forEach((dot, i) => {
            dot.innerText =
                i === currentImageIndex ? "●" : "○";
        });
}

function changeProductImage(direction) {

    if (productImages.length <= 1) return;

    currentImageIndex += direction;

    if (currentImageIndex < 0) {
        currentImageIndex = productImages.length - 1;
    }

    if (currentImageIndex >= productImages.length) {
        currentImageIndex = 0;
    }

    showProductImage(currentImageIndex);
}

// SHARE PRODUCT
async function shareProduct() {

    if (!product || !product.id) {
        alert("Product not available!");
        return;
    }

    const productUrl =
        window.location.origin +
        "/product.html?id=" +
        encodeURIComponent(product.id);

    const shareData = {
        title: product.name,
        text: `${product.name} - ₹${product.price}\nCheck this product on HyperLocal!`,
        url: productUrl
    };

    try {
        if (navigator.share) {
            await navigator.share(shareData);
        } else {
            await navigator.clipboard.writeText(productUrl);
            alert("Product link copied!");
        }

    } catch (error) {
        if (error.name !== "AbortError") {
            console.error("Share error:", error);
            alert("Unable to share product.");
        }
    }
}

// SUBMIT REVIEW
async function addReview() {

    try {
        if (!product || !product.id) {
            alert("Product not found.");
            return;
        }

        const user = JSON.parse(
            localStorage.getItem("user") || "null"
        );

        const token = localStorage.getItem("token");

        if (!user || !token) {
            alert("Please log in as a customer to submit a review.");
            return;
        }

        const rating = Number(
            document.getElementById("rating").value
        );

        const comment = document
            .getElementById("comment")
            .value.trim();

        if (!Number.isInteger(rating) ||
            rating < 1 || rating > 5) {
            alert("Please select a rating from 1 to 5.");
            return;
        }

        if (!comment || comment.length > 500) {
            alert("Please enter a comment of up to 500 characters.");
            return;
        }

        const response = await fetch(
            API + "/products/" + encodeURIComponent(product.id) + "/review",
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": "Bearer " + token
                },
                body: JSON.stringify({
                    rating,
                    comment
                })
            }
        );

        const data = await response.json();

        if (!response.ok) {
            alert(data.message || "Failed to submit review.");
            return;
        }

        alert(data.message || "Review added successfully!");

        await loadReviews();
        document.getElementById("comment").value = "";

    } catch (error) {
        console.error("Review submission error:", error);
        alert("Unable to submit review. Please try again.");
    }
}

// RELATED PRODUCTS
async function loadRelatedProducts() {

    try {
        const response = await fetch(
            API + "/related/" + encodeURIComponent(product.category)
        );

        const products = await response.json();

        const relatedContainer =
            document.getElementById("relatedProducts");

        relatedContainer.innerHTML = "";

        products.forEach(item => {

            if (String(item.id) === String(product.id) ||
                String(item._id) === String(product.id)) {
                return;
            }

            const card = document.createElement("div");
            card.className = "card";

            const image = document.createElement("img");
            image.src = item.image || "";
            image.width = 150;
            image.alt = item.name || "Product";

            const title = document.createElement("h3");
            title.textContent = item.name;

            const price = document.createElement("p");
            price.textContent = "₹" + item.price;

            card.append(image, title, price);

            card.addEventListener("click", () => {
                localStorage.setItem(
                    "selectedProduct",
                    JSON.stringify(item)
                );

                window.location.href =
                    "product.html?id=" + encodeURIComponent(item.id);
            });

            relatedContainer.appendChild(card);
        });

    } catch (error) {
        console.error("Related products error:", error);
    }
}

// LOAD CUSTOMER REVIEWS
async function loadReviews() {

    try {
        const reviewsDiv =
            document.getElementById("reviews");

        reviewsDiv.innerHTML = "<p>Loading reviews...</p>";

        const response = await fetch(
            API + "/products/" +
            encodeURIComponent(product.id) + "/reviews"
        );

        const reviews = await response.json();

        if (!response.ok) {
            reviewsDiv.innerHTML =
                "<p>Unable to load reviews.</p>";
            return;
        }

        if (!Array.isArray(reviews) || reviews.length === 0) {
            reviewsDiv.innerHTML =
                "<p>No reviews yet. Be the first to review!</p>";
            return;
        }

        reviewsDiv.innerHTML = reviews.map(review => `
            <div class="card">
                <h3>${escapeReviewText(review.user)}</h3>

                <p>${"⭐".repeat(
                    Math.max(0, Math.min(5, Number(review.rating) || 0))
                )}</p>

                <p>${escapeReviewText(review.comment)}</p>

                <small>
                    ${review.createdAt
                        ? new Date(review.createdAt).toLocaleDateString()
                        : ""}
                </small>
            </div>
        `).join("");

    } catch (error) {
        console.error("Load reviews error:", error);

        document.getElementById("reviews").innerHTML =
            "<p>Unable to load reviews.</p>";
    }
}

// SAFE REVIEW TEXT
function escapeReviewText(value) {
    const div = document.createElement("div");
    div.textContent = String(value ?? "");
    return div.innerHTML;
}

// START PRODUCT PAGE
initializeProduct();