import { messaging } from "./firebase.js";

import {
    getToken,
    onMessage
} from "https://www.gstatic.com/firebasejs/12.1.0/firebase-messaging.js";

async function requestPermission() {
    try {
        if (!("Notification" in window)) {
            console.log("Notifications are not supported.");
            return;
        }

        const permission = await Notification.requestPermission();

        if (permission !== "granted") {
            console.log("Notification permission not granted.");
            return;
        }

        const registration = await navigator.serviceWorker.register(
            "/firebase-messaging-sw.js"
        );

        const token = await getToken(messaging, {
            vapidKey: "BIqCAcR_wd3f_-5F125DQxIQ6r_4PS1bINZC6roCYJD1V6mAQPqm2askTVjgpndaD0DpwCom9BUK5FWcHaL2gQQ",
            serviceWorkerRegistration: registration
        });

        if (!token) {
            console.error("Firebase token not generated.");
            return;
        }

        const response = await fetch(
            "https://hyperlocal-backend-84rs.onrender.com/save-fcm-token",
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": "Bearer " + localStorage.getItem("token")
                },
                body: JSON.stringify({ token })
            }
        );

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.message || "Token save failed");
        }

        console.log("✅ FCM token registered successfully.");

    } catch (error) {
        console.error("FCM registration error:", error);
    }
}

requestPermission();

onMessage(messaging, (payload) => {
    console.log("Foreground notification:", payload);

    if (payload.notification) {
        new Notification(payload.notification.title, {
            body: payload.notification.body,
            icon: "/logo.png"
        });
    }
});