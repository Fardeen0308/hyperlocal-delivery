let wishlist = [];

function loadWishlist() {
    wishlist = JSON.parse(
        localStorage.getItem("wishlist") || "[]"
    );

    renderWishlist();
}

function saveWishlist() {
    localStorage.setItem(
        "wishlist",
        JSON.stringify(wishlist)
    );
}

function renderWishlist() {

    const container = document.getElementById("wishlist");

    container.innerHTML = "";

    if (wishlist.length === 0) {
        container.innerHTML = `
            <div class="card">
                <h2>Your Wishlist is Empty ❤️</h2>
                <p>Add products you love!</p>
                <a href="index.html">Explore Products</a>
            </div>
        `;
        return;
    }

    wishlist.forEach((product, index) => {

        const card = document.createElement("div");
        card.className = "card wishlist-card";
        card.style.cursor = "pointer";

        const image = document.createElement("img");
        image.src = product.image || "";
        image.width = 200;
        image.height = 200;
        image.alt = product.name || "Product";

        const name = document.createElement("h2");
        name.textContent = product.name || "Product";

        const price = document.createElement("p");
        price.textContent = "₹" + product.price;

        const removeButton = document.createElement("button");
        removeButton.textContent = "❤️ Remove from Wishlist";

        removeButton.addEventListener("click", (event) => {
            event.stopPropagation();
            removeWishlistProduct(index);
        });

        card.appendChild(image);
        card.appendChild(name);
        card.appendChild(price);
        card.appendChild(removeButton);

        card.addEventListener("click", () => {
            openWishlistProduct(index);
        });

        container.appendChild(card);
    });
}

function openWishlistProduct(index) {

    const selectedProduct = wishlist[index];

    if (!selectedProduct || !selectedProduct.id) {
        alert("Product information is missing. Please add it again.");
        return;
    }

    localStorage.setItem(
        "selectedProduct",
        JSON.stringify(selectedProduct)
    );

    window.location.href = "product.html";
}

function removeWishlistProduct(index) {

    if (index < 0 || index >= wishlist.length) return;

    const removedProduct = wishlist[index];

    wishlist.splice(index, 1);

    saveWishlist();
    renderWishlist();

    alert(removedProduct.name + " removed from Wishlist ❤️");
}

loadWishlist();