const token = localStorage.getItem("token");

const authHeaders = {
    "Authorization": "Bearer " + token
};
const user = JSON.parse(localStorage.getItem("user"));

if (!user || user.role !== "admin") {
    alert("Access Denied");
    window.location.href = "login.html";
}

async function loadPartners() {

    const response = await fetch(
    "https://hyperlocal-backend-84rs.onrender.com/delivery-partners",
    {
        headers: authHeaders
    }
);
    const partners = await response.json();

    document.getElementById("totalPartners").innerText =
partners.length;

document.getElementById("availablePartners").innerText =
partners.filter(p => p.status === "Available").length;

document.getElementById("busyPartners").innerText =
partners.filter(p => p.status === "Busy").length;

document.getElementById("offlinePartners").innerText =
partners.filter(p => p.status === "Offline").length;

    const search = document
        .getElementById("search")
        .value
        .toLowerCase();

        const filter =
document.getElementById("statusFilter").value;

    const container = document.getElementById("partners");

    container.innerHTML = "";

    partners
        .filter(partner=>{

const matchSearch=
partner.name.toLowerCase().includes(search);

const matchStatus=
filter==="" || partner.status===filter;

return matchSearch && matchStatus;

})
        .forEach(partner => {

            container.innerHTML += `
            <div class="card">

                <h2>${partner.name}</h2>

                <p>📧 ${partner.email}</p>

                <p>📱 ${partner.phone}</p>

                <p>📦 Deliveries: ${partner.totalDeliveries || 0}</p>

<p>💰 Earnings: ₹${partner.totalEarnings || 0}</p>

<p>⭐ Rating: ${partner.rating || 0}/5</p>

<p>📦 Current Order:

${partner.currentOrder || "None"}

</p>

                <p>Status</p>

                <select id="status-${partner.id}">
                    <option value="Available" ${partner.status === "Available" ? "selected" : ""}>Available</option>
                    <option value="Busy" ${partner.status === "Busy" ? "selected" : ""}>Busy</option>
                    <option value="Offline" ${partner.status === "Offline" ? "selected" : ""}>Offline</option>
                </select>

                <br><br>

                <button onclick="updateStatus('${partner.email}','${partner.id}')">
                    💾 Update Status
                </button>

                <button onclick="deletePartner('${partner.id}')">
                    ❌ Delete
                </button>

               <button onclick="toggleBlock('${partner.id}', ${partner.blocked === true})">
    ${partner.blocked === true ? "🔓 Unblock" : "🚫 Block"}
</button>

            </div>
            `;

        });

}

async function updateStatus(email, id) {

    const status = document.getElementById("status-" + id).value;

    try {
        const response = await fetch(
            "https://hyperlocal-backend-84rs.onrender.com/delivery-partners/status",
            {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": "Bearer " + token
                },
                body: JSON.stringify({
                    email,
                    status
                })
            }
        );

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.message || "Unable to update status");
        }

        alert(data.message || "Status updated successfully!");
        loadPartners();

    } catch (error) {
        console.error("Update status error:", error);
        alert(error.message);
    }
}
async function deletePartner(id) {

    if (!confirm("Delete this delivery partner?")) return;

    try {
        const response = await fetch(
            "https://hyperlocal-backend-84rs.onrender.com/delivery-partners/" + id,
            {
                method: "DELETE",
                headers: authHeaders
            }
        );

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.message || "Unable to delete partner");
        }

        alert(data.message || "Delivery partner deleted!");
        loadPartners();

    } catch (error) {
        console.error("Delete partner error:", error);
        alert(error.message);
    }
}
loadPartners();
setInterval(loadPartners, 10000);
async function toggleBlock(id, currentlyBlocked) {

    const blocked = !currentlyBlocked;

    const action = blocked ? "block" : "unblock";

    if (!confirm(`Are you sure you want to ${action} this delivery partner?`)) {
        return;
    }

    try {
        const response = await fetch(
            "https://hyperlocal-backend-84rs.onrender.com/delivery-partners/" + id + "/block",
            {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": "Bearer " + token
                },
                body: JSON.stringify({ blocked })
            }
        );

        const data = await response.json();

        if (!response.ok) {
            alert(data.message || "Unable to update account");
            return;
        }

        alert(data.message);
        loadPartners();

    } catch (error) {
        console.error("Block/unblock error:", error);
        alert("Server connection error");
    }
}