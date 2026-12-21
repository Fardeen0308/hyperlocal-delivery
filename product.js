let product = JSON.parse(
    localStorage.getItem("selectedProduct")
);

let container = document.getElementById("productDetails");

let productImages = product.images?.length
    ? product.images
    : [product.image];

let currentImageIndex = 0;

container.innerHTML = `
<div class="card">

    <div class="detail-image-slider">

        <button type="button" onclick="changeProductImage(-1)">
            ❮
        </button>

        <img
            id="detailProductImage"
            src="${productImages[0]}"
            width="250"
            height="250"
        >

        <button type="button" onclick="changeProductImage(1)">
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

</div>
`;

function showProductImage(index) {

    currentImageIndex = index;

    document.getElementById("detailProductImage").src =
        productImages[currentImageIndex];

    document.querySelectorAll("#detailImageDots span")
        .forEach((dot, i) => {
            dot.innerText = i === currentImageIndex ? "●" : "○";
        });
}

function changeProductImage(direction) {

    currentImageIndex += direction;

    if (currentImageIndex < 0) {
        currentImageIndex = productImages.length - 1;
    }

    if (currentImageIndex >= productImages.length) {
        currentImageIndex = 0;
    }

    showProductImage(currentImageIndex);
}

async function addReview() {
    try {
        const product = JSON.parse(
            localStorage.getItem("selectedProduct")
        );

        const user = JSON.parse(
            localStorage.getItem("user")
        );

        const token = localStorage.getItem("token");

        if (!product || !product.id) {
            alert("Product not found. Please reopen the product.");
            return;
        }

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

        if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
            alert("Please select a rating from 1 to 5.");
            return;
        }

        if (!comment || comment.length > 500) {
            alert("Please enter a comment of up to 500 characters.");
            return;
        }

        const response = await fetch(
            `https://hyperlocal-backend-84rs.onrender.com/products/${product.id}/review`,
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
        location.reload();

    } catch (error) {
        console.error("Review submission error:", error);
        alert("Unable to submit review. Please try again.");
    }
}
   

async function loadRelatedProducts(){

    const product =
    JSON.parse(localStorage.getItem("selectedProduct"));

    const response = await fetch(
        "https://hyperlocal-backend-84rs.onrender.com/related/" + product.category
    );

    const products = await response.json();

    const container =
    document.getElementById("relatedProducts");

    container.innerHTML = "";

    products.forEach(item => {

        if(item._id !== product.id){

            container.innerHTML += `
            <div class="card">

                <img src="${item.image}"
                     width="150">

                <h3>${item.name}</h3>

                <p>₹${item.price}</p>

            </div>
            `;

        }

    });

}
loadRelatedProducts();


async function loadReviews() {
    try {
        const product = JSON.parse(
            localStorage.getItem("selectedProduct")
        );

        const reviewsDiv = document.getElementById("reviews");

        if (!product || !product.id || !reviewsDiv) {
            return;
        }

        reviewsDiv.innerHTML = "<p>Loading reviews...</p>";

        const response = await fetch(
            `https://hyperlocal-backend-84rs.onrender.com/products/${product.id}/reviews`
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

                <p>${"⭐".repeat(Number(review.rating))}</p>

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

function escapeReviewText(value) {
    const div = document.createElement("div");
    div.textContent = String(value ?? "");
    return div.innerHTML;
}

loadReviews();