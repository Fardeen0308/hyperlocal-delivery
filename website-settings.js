const API = "https://hyperlocal-backend-84rs.onrender.com";

async function loadSettings() {
    try {
        const token = localStorage.getItem("token");

        const response = await fetch(`${API}/settings`, {
            headers: {
                "Authorization": `Bearer ${token}`
            }
        });

        const settings = await response.json();

        if (!response.ok) {
            throw new Error(settings.message || "Unable to load settings");
        }

        document.getElementById("websiteName").value =
            settings.websiteName || "";

        document.getElementById("supportEmail").value =
            settings.supportEmail || "";

        document.getElementById("supportPhone").value =
            settings.supportPhone || "";

        document.getElementById("announcement").value =
            settings.announcement || "";

    } catch (error) {
        console.error("Load settings error:", error);
        alert(error.message);
    }
}

async function saveSettings() {
    try {
        const token = localStorage.getItem("token");

        const websiteName =
            document.getElementById("websiteName").value.trim();

        const supportEmail =
            document.getElementById("supportEmail").value.trim();

        const supportPhone =
            document.getElementById("supportPhone").value.trim();

        const announcement =
            document.getElementById("announcement").value.trim();

        const response = await fetch(`${API}/settings`, {
            method: "PUT",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${token}`
            },
            body: JSON.stringify({
                websiteName,
                supportEmail,
                supportPhone,
                announcement
            })
        });

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.message || "Unable to save settings");
        }

        alert(data.message);

    } catch (error) {
        console.error("Save settings error:", error);
        alert(error.message);
    }
}

loadSettings();