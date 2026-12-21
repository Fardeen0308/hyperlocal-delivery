const API_URL = "https://hyperlocal-backend-84rs.onrender.com";

document.addEventListener("DOMContentLoaded", loadInvoice);

async function loadInvoice() {
    try {
        const token = localStorage.getItem("token");
        const savedUser = localStorage.getItem("user");
        const orderId = new URLSearchParams(window.location.search).get("id");

        if (!token || !savedUser) {
            throw new Error("Please log in to view this invoice.");
        }

        if (!orderId) {
            throw new Error("Order ID is missing.");
        }

        const user = JSON.parse(savedUser);
        const role = user.role;

        let endpoint;

        if (role === "admin") {
            endpoint = `${API_URL}/orders`;
        } else if (role === "store_owner") {
            endpoint = `${API_URL}/my-store/orders`;
        } else {
            throw new Error("You are not authorized to view this invoice.");
        }

        const response = await fetch(endpoint, {
            headers: {
                Authorization: "Bearer " + token
            }
        });

        if (!response.ok) {
            throw new Error("Unable to load order details.");
        }

        const orders = await response.json();

        const order = orders.find(item =>
            String(item.id) === String(orderId)
        );

        if (!order) {
            throw new Error("Order not found.");
        }

        displayInvoice(order, role);

    } catch (error) {
        console.error("Invoice Error:", error);

        document.getElementById("invoice-products").innerHTML = `
            <tr>
                <td colspan="5">${escapeHTML(error.message)}</td>
            </tr>
        `;
    }
}

function displayInvoice(order, role) {

    const isStoreOwner = role === "store_owner";

    let products = Array.isArray(order.products)
        ? order.products
        : [];

    // Store owners should only see their own products.
    if (isStoreOwner) {
        const storeId = products.find(product =>
            product.store_id !== undefined &&
            product.store_id !== null
        )?.store_id;

        if (storeId === undefined) {
            throw new Error("Store information is missing from this order.");
        }

        products = products.filter(product =>
            String(product.store_id) === String(storeId)
        );
    }

    if (products.length === 0) {
        throw new Error("No products found for this invoice.");
    }

    const productSubtotal = products.reduce((total, product) => {
        return total +
            (Number(product.price) * Number(product.quantity));
    }, 0);

    document.getElementById("invoice-number").textContent =
        "Order: " + order.id;

    document.getElementById("invoice-date").textContent =
        "Date: " + formatDate(order.created_at);

    document.getElementById("customer-name").textContent =
        order.customerName || "Customer";

    document.getElementById("customer-phone").textContent =
        order.phone || order.customerPhone || "";

    document.getElementById("customer-address").textContent =
        order.address || "";

    document.getElementById("payment-method").textContent =
        getPaymentMethod(order.payment);

    document.getElementById("order-status").textContent =
        order.status || "Pending";

    const productRows = products.map((product, index) => {
        const quantity = Number(product.quantity) || 0;
        const price = Number(product.price) || 0;
        const total = quantity * price;

        return `
            <tr>
                <td>${index + 1}</td>
                <td>${escapeHTML(product.name || "Product")}</td>
                <td>${quantity}</td>
                <td>${formatMoney(price)}</td>
                <td>${formatMoney(total)}</td>
            </tr>
        `;
    }).join("");

    document.getElementById("invoice-products").innerHTML =
        productRows;

    if (isStoreOwner) {

        // Store invoice: only the store's product sales.
        document.getElementById("subtotal-label").textContent =
            "Store Product Subtotal";

        document.getElementById("invoice-subtotal").textContent =
            formatMoney(productSubtotal);

        document.getElementById("delivery-row").style.display = "none";
        document.getElementById("gst-row").style.display = "none";
        document.getElementById("discount-row").style.display = "none";

        document.getElementById("grand-total-label").textContent =
            "Store Subtotal";

        document.getElementById("invoice-grand-total").textContent =
            formatMoney(productSubtotal);

    } else {

        // Admin invoice: complete customer order.
        const subtotal = Number(order.subtotal) || productSubtotal;
        const delivery = Number(order.delivery) || 0;
        const gst = Number(order.gst) || 0;
        const discount = Number(order.discount) || 0;
        const grandTotal = Number(order.grandTotal) ||
            (subtotal + delivery + gst - discount);

        document.getElementById("invoice-subtotal").textContent =
            formatMoney(subtotal);

        document.getElementById("invoice-delivery").textContent =
            formatMoney(delivery);

        document.getElementById("invoice-gst").textContent =
            formatMoney(gst);

        document.getElementById("invoice-discount").textContent =
            formatMoney(discount);

        document.getElementById("invoice-grand-total").textContent =
            formatMoney(grandTotal);
    }
}

function formatMoney(amount) {
    return "₹" + Number(amount || 0).toFixed(2);
}

function formatDate(date) {
    if (!date) return "Not available";

    const parsedDate = new Date(date);

    if (isNaN(parsedDate.getTime())) return "Not available";

    return parsedDate.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric"
    });
}

function getPaymentMethod(payment) {
    if (!payment) return "Not available";

    if (typeof payment === "string") return payment;

    return payment.method ||
        payment.paymentMethod ||
        payment.type ||
        "Not available";
}

function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[character]);
}