/* =========================
   ADMIN PANEL
   Firebase Auth (admin emails only) + Realtime Database + Cloudinary uploads
========================= */

import { auth, isAdminEmail } from "../firebase-config.js";
import {
    signInWithEmailAndPassword,
    sendPasswordResetEmail,
    signOut,
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-auth.js";

import {
    getProducts,
    addProduct,
    initProducts,
    onProductsChange,
    seedProductsIfEmpty,
    isCloudEnabled,
    getStorageMode
} from "./products.js";

import {
    uploadImage,
    validateImageFile,
    cloudinaryImageUrl,
    CloudinaryError
} from "./cloudinary.js";

import { isCloudinaryConfigured } from "../cloudinary-config.js";
import { subscribeToOrders } from "./orders.js";
import { subscribeToCustomers } from "./customers.js";
import { readWishlist } from "./wishlist-store.js";
import { prepareBulkImport, BULK_TEMPLATE_CSV } from "./bulk-import.js?v=20261110g";

document.addEventListener("DOMContentLoaded", function () {
    const adminContainer = document.getElementById("admin");

    if (!adminContainer) {
        console.error("Admin container not found!");
        return;
    }

    fetch("admin.html?v=20261110g")
        .then(function (response) {
            if (!response.ok) {
                throw new Error("Could not load admin.html");
            }
            return response.text();
        })
        .then(function (html) {
            adminContainer.innerHTML = html;
            initializeAdmin();
        })
        .catch(function (error) {
            console.error("Admin loading error:", error);
            adminContainer.innerHTML =
                "<p>Admin panel could not load. Refresh the page and try again.</p>";
        });

    function initializeAdmin() {
        const loginBtn = document.getElementById("loginBtn");
        const forgotPasswordBtn = document.getElementById("forgotPasswordBtn");
        const logoutBtn = document.getElementById("logoutBtn");
        const loginBox = document.getElementById("adminLogin");
        const dashboard = document.getElementById("adminDashboard");
        const loginMessage = document.getElementById("loginMessage");
        const addProductBtn = document.getElementById("addProductBtn");
        const storageStatus = document.getElementById("adminStorageStatus");
        const imageInput = document.getElementById("newProductImages");
        const imageStatus = document.getElementById("imageStatus");
        const preview = document.getElementById("imagePreview");
        const orderCount = document.getElementById("orderCount");
        const orderList = document.getElementById("adminOrderList");
        const customerCount = document.getElementById("customerCount");
        const customerList = document.getElementById("adminCustomerList");
        const customersCard = document.getElementById("customersCard");
        const customersSection = document.getElementById("adminCustomersSection");
        const hideCustomersBtn = document.getElementById("hideCustomersBtn");
        const productsCard = document.getElementById("productsCard");
        const productsSection = document.getElementById("adminProductsSection");
        const hideProductsBtn = document.getElementById("hideProductsBtn");
        const productList = document.getElementById("adminProductList");
        const wishlistCard = document.getElementById("wishlistCard");
        const wishlistSection = document.getElementById("adminWishlistSection");
        const hideWishlistBtn = document.getElementById("hideWishlistBtn");
        const wishlistList = document.getElementById("adminWishlistList");
        const favoritesCard = document.getElementById("favoritesCard");
        const favoritesSection = document.getElementById("adminFavoritesSection");
        const hideFavoritesBtn = document.getElementById("hideFavoritesBtn");
        const favoritesList = document.getElementById("adminFavoritesList");
        const ordersCard = document.getElementById("ordersCard");
        const ordersSection = document.getElementById("adminOrdersSection");
        const hideOrdersBtn = document.getElementById("hideOrdersBtn");

        const bulkDataFile = document.getElementById("bulkDataFile");
        const bulkImageFiles = document.getElementById("bulkImageFiles");
        const bulkUpdateExisting = document.getElementById("bulkUpdateExisting");
        const bulkPreviewBtn = document.getElementById("bulkPreviewBtn");
        const bulkImportBtn = document.getElementById("bulkImportBtn");
        const bulkClearBtn = document.getElementById("bulkClearBtn");
        const bulkTemplateBtn = document.getElementById("bulkTemplateBtn");
        const bulkMessage = document.getElementById("bulkMessage");
        const bulkProgress = document.getElementById("bulkProgress");
        const bulkProgressBar = document.getElementById("bulkProgressBar");
        const bulkSummary = document.getElementById("bulkSummary");
        const bulkPreviewList = document.getElementById("bulkPreviewList");
        const bulkUnmatched = document.getElementById("bulkUnmatched");

        let isAdmin = false;
        let previewUrls = [];
        let unsubscribeOrders = null;
        let unsubscribeCustomers = null;
        let bulkPrepared = null;
        let bulkDataText = "";
        let bulkDataName = "";
        let bulkThumbUrls = [];
        let bulkBusy = false;

        /* ---------- helpers ---------- */

        function setMessage(element, text, color) {
            if (!element) return;
            element.textContent = text;
            element.style.color = color || "";
        }

        function updateCounts() {
            const wishlist = readWishlist();
            const favorites = readFavorites();

            const wishlistCount = document.getElementById("adminWishlistCount");
            const favoriteCount = document.getElementById("adminFavoriteCount");
            const productCount = document.getElementById("productCount");

            if (wishlistCount) wishlistCount.textContent = wishlist.length;
            if (favoriteCount) favoriteCount.textContent = favorites.length;
            if (productCount) productCount.textContent = getProducts().length;

            renderProducts();
            renderWishlist();
            renderFavorites();
        }

        function readFavorites() {
            try {
                const saved = JSON.parse(
                    localStorage.getItem("marviqueFavorites") || "[]"
                );

                return Array.isArray(saved) ? saved : [];
            } catch (error) {
                return [];
            }
        }

        function formatPrice(value) {
            if (value == null || value === "") {
                return "Price on request";
            }

            const price = Number(value);

            if (!Number.isFinite(price)) {
                return "Price on request";
            }

            return "₹" + price.toLocaleString("en-IN") + " / sq.ft";
        }

        function showEmpty(list, text) {
            const message = document.createElement("p");
            message.className = "admin-order-empty";
            message.textContent = text;
            list.appendChild(message);
        }

        function appendInfoCard(list, options) {
            const card = document.createElement("article");
            card.className = "admin-customer";

            const head = document.createElement("div");
            head.className = "admin-customer-head";

            const title = document.createElement("strong");
            title.textContent = options.title || "Item";

            const badge = document.createElement("span");
            badge.className = "admin-customer-badge";
            badge.textContent = options.badge || "ITEM";

            head.append(title, badge);
            card.appendChild(head);

            (options.lines || []).forEach(function (line) {
                if (!line) return;

                const p = document.createElement("p");
                p.className = "admin-customer-email";
                p.textContent = line;
                card.appendChild(p);
            });

            if (options.images && options.images.length) {
                const gallery = document.createElement("div");
                gallery.className = "admin-item-images";

                options.images.forEach(function (url) {
                    if (!url) return;

                    const img = document.createElement("img");
                    img.src = cloudinaryImageUrl(url, 200);
                    img.alt = (options.title || "Product") + " image";
                    img.loading = "lazy";

                    gallery.appendChild(img);
                });

                if (gallery.children.length) {
                    card.appendChild(gallery);
                }
            }

            list.appendChild(card);
        }

        function renderProducts() {
            if (!productList) return;

            const products = getProducts();
            productList.innerHTML = "";

            if (!products.length) {
                showEmpty(productList, "No products yet.");
                return;
            }

            products.forEach(function (product) {
                const images = Array.isArray(product.images)
                    ? product.images.filter(Boolean)
                    : [];

                if (!images.length && product.image) {
                    images.push(product.image);
                }

                appendInfoCard(productList, {
                    title: product.name || product.id || "Product",
                    badge: product.category || "PRODUCT",
                    images: images,
                    lines: [
                        product.description || "",
                        formatPrice(product.price),
                        [product.finish, product.size]
                            .filter(Boolean)
                            .join(" · "),
                        product.quantity != null
                            ? "Stock: " + product.quantity + " pcs"
                            : ""
                    ]
                });
            });
        }

        function renderWishlist() {
            if (!wishlistList) return;

            const items = readWishlist();
            wishlistList.innerHTML = "";

            if (!items.length) {
                showEmpty(wishlistList, "No wishlist items saved yet.");
                return;
            }

            items.forEach(function (item) {
                appendInfoCard(wishlistList, {
                    title: item.name || item.id || "Item",
                    badge: item.category || "WISHLIST",
                    lines: [
                        formatPrice(item.price),
                        [item.finish, item.size]
                            .filter(Boolean)
                            .join(" · ")
                    ]
                });
            });
        }

        function renderFavorites() {
            if (!favoritesList) return;

            const items = readFavorites();
            favoritesList.innerHTML = "";

            if (!items.length) {
                showEmpty(favoritesList, "No favorites saved yet.");
                return;
            }

            items.forEach(function (item) {
                if (item && typeof item === "object") {
                    appendInfoCard(favoritesList, {
                        title: item.name || item.title || item.id || "Favorite",
                        badge: item.category || "FAVORITE",
                        lines: [
                            formatPrice(item.price),
                            [item.finish, item.size]
                                .filter(Boolean)
                                .join(" · ")
                        ]
                    });
                    return;
                }

                appendInfoCard(favoritesList, {
                    title: String(item),
                    badge: "FAVORITE",
                    lines: []
                });
            });
        }

        function updateStorageStatus() {
            if (!storageStatus) return;

            if (isCloudEnabled()) {
                storageStatus.textContent =
                    "✓ Connected to Firebase Realtime Database. Changes are live for all visitors.";
                storageStatus.style.color = "#7ac77a";
            } else {
                storageStatus.textContent =
                    "⚠ Firebase Realtime Database unavailable. Products are saved in this browser only.";
                storageStatus.style.color = "#e0b25c";
            }

            if (!isCloudinaryConfigured() && imageStatus) {
                imageStatus.textContent =
                    "Cloudinary is not configured yet. Add cloudName and uploadPreset in cloudinary-config.js.";
                imageStatus.style.color = "#e0b25c";
            }
        }

        function formatAmount(paise) {
            return "₹" + (Number(paise || 0) / 100).toLocaleString("en-IN", {
                maximumFractionDigits: 2
            });
        }

        function formatDateTime(value) {
            if (!value) return "—";

            const date = new Date(value);

            if (isNaN(date.getTime())) return "—";

            return date.toLocaleString("en-IN", {
                dateStyle: "medium",
                timeStyle: "short"
            });
        }

        function providerLabel(user) {
            const provider =
                user && user.providerData && user.providerData[0]
                    ? user.providerData[0].providerId
                    : "password";

            const labels = {
                password: "Email & password",
                "google.com": "Google",
                "github.com": "GitHub",
                "facebook.com": "Facebook",
                "apple.com": "Apple"
            };

            return labels[provider] || provider;
        }

        function renderUserDetails(user) {
            const account = document.getElementById("adminAccount");

            if (!account || !user) return;

            const email = user.email || "—";

            const avatar = document.getElementById("adminAccountAvatar");
            const emailEl = document.getElementById("adminAccountEmail");
            const nameEl = document.getElementById("adminAccountName");
            const verifiedEl = document.getElementById("adminAccountVerified");
            const uidEl = document.getElementById("adminAccountUid");
            const providerEl = document.getElementById("adminAccountProvider");
            const createdEl = document.getElementById("adminAccountCreated");
            const lastLoginEl = document.getElementById("adminAccountLastLogin");

            if (avatar) avatar.textContent = (email.charAt(0) || "A").toUpperCase();
            if (emailEl) emailEl.textContent = email;
            if (nameEl) nameEl.textContent = user.displayName || "Not set";
            if (verifiedEl) {
                verifiedEl.textContent = user.emailVerified ? "Yes" : "No";
            }
            if (uidEl) uidEl.textContent = user.uid || "—";
            if (providerEl) providerEl.textContent = providerLabel(user);
            if (createdEl) {
                createdEl.textContent = formatDateTime(
                    user.metadata && user.metadata.creationTime
                );
            }
            if (lastLoginEl) {
                lastLoginEl.textContent = formatDateTime(
                    user.metadata && user.metadata.lastSignInTime
                );
            }

            account.hidden = false;
        }

        function renderOrders(orders, error) {
            if (orderCount) {
                orderCount.textContent = orders.length;
            }

            if (!orderList) return;

            orderList.innerHTML = "";

            if (error) {
                const message = document.createElement("p");
                message.className = "admin-order-empty";
                message.textContent =
                    "Orders could not be loaded. Deploy the updated database rules.";
                orderList.appendChild(message);
                return;
            }

            if (!orders.length) {
                const message = document.createElement("p");
                message.className = "admin-order-empty";
                message.textContent = "No orders yet.";
                orderList.appendChild(message);
                return;
            }

            const statusLabels = {
                paid: "PAID",
                authorized: "AUTHORIZED",
                created: "PENDING",
                failed: "FAILED"
            };

            orders.slice(0, 50).forEach(function (order) {
                const status = String(order.status || "created").toLowerCase();

                const card = document.createElement("article");
                card.className = "admin-order";

                const head = document.createElement("div");
                head.className = "admin-order-head";

                const title = document.createElement("strong");
                title.textContent = order.productName || order.productId || "Product";

                const badge = document.createElement("span");
                badge.className =
                    "admin-order-status admin-order-status--" + status;
                badge.textContent = statusLabels[status] || status.toUpperCase();

                head.append(title, badge);

                const details = document.createElement("p");
                details.className = "admin-order-meta";
                details.textContent =
                    (order.quantity || 0) +
                    " sq.ft × ₹" +
                    Number(order.unitPrice || 0).toLocaleString("en-IN") +
                    " = " +
                    formatAmount(order.amount);

                const customer = document.createElement("p");
                customer.className = "admin-order-customer";

                const customerName =
                    order.customer && order.customer.name
                        ? order.customer.name
                        : "Unknown customer";
                const customerPhone =
                    order.customer && order.customer.phone
                        ? " · " + order.customer.phone
                        : "";

                customer.textContent = customerName + customerPhone;

                const footer = document.createElement("p");
                footer.className = "admin-order-meta admin-order-footer";

                const created = order.createdAt
                    ? new Date(Number(order.createdAt)).toLocaleString("en-IN")
                    : "";

                footer.textContent =
                    created +
                    (order.paymentId ? " · " + order.paymentId : "");

                card.append(head, details, customer, footer);
                orderList.appendChild(card);
            });
        }

        function setSectionOpen(card, section, open) {
            if (!section) return;

            section.hidden = !open;

            if (card) {
                card.setAttribute("aria-expanded", String(open));
                card.classList.toggle("is-open", open);
            }

            if (open) {
                section.scrollIntoView({
                    behavior: "smooth",
                    block: "start"
                });
            }
        }

        function closeAllSections() {
            [
                [productsCard, productsSection],
                [customersCard, customersSection],
                [wishlistCard, wishlistSection],
                [favoritesCard, favoritesSection],
                [ordersCard, ordersSection]
            ].forEach(function (pair) {
                setSectionOpen(pair[0], pair[1], false);
            });
        }

        function setupSectionToggle(card, section, hideBtn) {
            if (card && section) {
                function toggle() {
                    setSectionOpen(card, section, !!section.hidden);
                }

                card.addEventListener("click", toggle);

                card.addEventListener("keydown", function (event) {
                    if (event.key !== "Enter" && event.key !== " ") return;

                    event.preventDefault();
                    toggle();
                });
            }

            if (hideBtn) {
                hideBtn.addEventListener("click", function () {
                    setSectionOpen(card, section, false);

                    if (card) {
                        card.focus();
                    }
                });
            }
        }

        function renderCustomers(customers, error) {
            const visibleCustomers = customers.filter(function (customer) {
                return !isAdminEmail(customer.email);
            });

            if (customerCount) {
                customerCount.textContent = visibleCustomers.length;
            }

            if (!customerList) return;

            customerList.innerHTML = "";

            if (error) {
                const message = document.createElement("p");
                message.className = "admin-order-empty";
                message.textContent =
                    "Customers could not be loaded. Deploy the updated database rules.";
                customerList.appendChild(message);
                return;
            }

            if (!visibleCustomers.length) {
                const message = document.createElement("p");
                message.className = "admin-order-empty";
                message.textContent = "No customers have signed in yet.";
                customerList.appendChild(message);
                return;
            }

            visibleCustomers.forEach(function (customer) {
                const card = document.createElement("article");
                card.className = "admin-customer";

                const head = document.createElement("div");
                head.className = "admin-customer-head";

                const title = document.createElement("strong");
                title.textContent =
                    customer.name || customer.email || "Customer";

                const badge = document.createElement("span");
                badge.className = "admin-customer-badge";
                badge.textContent = "CUSTOMER";

                head.append(title, badge);

                const email = document.createElement("p");
                email.className = "admin-customer-email";
                email.textContent = customer.email || "No email";

                const metaParts = [];

                if (customer.phone) {
                    metaParts.push("Phone: " + customer.phone);
                }

                metaParts.push(
                    customer.emailVerified
                        ? "Email verified"
                        : "Email not verified"
                );

                if (customer.provider) {
                    metaParts.push(customer.provider);
                }

                const meta = document.createElement("p");
                meta.className = "admin-order-meta";
                meta.textContent = metaParts.join(" · ");

                const footerParts = [];

                if (customer.lastLogin) {
                    footerParts.push(
                        "Last login: " + formatDateTime(customer.lastLogin)
                    );
                }

                if (customer.lastVisit) {
                    footerParts.push(
                        "Last visit: " + formatDateTime(customer.lastVisit)
                    );
                }

                if (customer.createdAt) {
                    footerParts.push(
                        "Joined: " + formatDateTime(customer.createdAt)
                    );
                }

                if (customer.uid) {
                    footerParts.push("UID: " + customer.uid);
                }

                const footer = document.createElement("p");
                footer.className = "admin-order-meta admin-order-footer";
                footer.textContent = footerParts.join(" · ");

                card.append(head, email, meta, footer);
                customerList.appendChild(card);
            });
        }

         
        function resetImagePreview(clearInput) {
    previewUrls.forEach(function (url) {
        URL.revokeObjectURL(url);
    });

    previewUrls = [];

    if (preview) {
        preview.innerHTML = "";
        preview.hidden = true;
    }

    if (imageInput && clearInput !== false) {
        imageInput.value = "";
    }

    if (imageStatus) {
        imageStatus.textContent = "";
    }
}

        function setBusy(busy, label) {
            if (!addProductBtn) return;

            addProductBtn.disabled = busy;
            addProductBtn.textContent = busy ? (label || "Saving...") : "Add Product";
        }

        function showDashboard(user) {
            if (!loginBox || !dashboard) return;

            loginBox.style.display = "none";
            dashboard.style.display = "block";

            renderUserDetails(user);
            updateCounts();

            if (!unsubscribeOrders) {
                unsubscribeOrders = subscribeToOrders(renderOrders);
            }

            if (!unsubscribeCustomers) {
                unsubscribeCustomers = subscribeToCustomers(renderCustomers);
            }

            initProducts().then(function () {
                updateCounts();
                updateStorageStatus();

                if (isCloudEnabled()) {
                    seedProductsIfEmpty()
                        .then(function (result) {
                            if (result.seeded) {
                                console.info("Seeded Firebase with default products.");
                            }
                        })
                        .catch(function (error) {
                            console.warn("Could not seed products:", error);
                        });
                }
            });
        }

        function showLogin() {
            if (loginBox) loginBox.style.display = "block";
            if (dashboard) dashboard.style.display = "none";
        }

        /* ---------- auth state ---------- */

        onAuthStateChanged(auth, function (user) {
            if (user && isAdminEmail(user.email)) {
                isAdmin = true;
                setMessage(loginMessage, "");
                showDashboard(user);
                return;
            }

            isAdmin = false;
            showLogin();

            if (user) {
                setMessage(
                    loginMessage,
                    "This account is not an admin. Sign in with an admin email.",
                    "red"
                );
                signOut(auth).catch(function (error) {
                    console.error("Sign out error:", error);
                });
            }
        });

        /* ---------- login / logout ---------- */

        if (loginBtn) {
            loginBtn.addEventListener("click", async function () {
                const email = document.getElementById("adminUsername").value.trim();
                const password = document.getElementById("adminPassword").value;

                if (!email || !password) {
                    setMessage(loginMessage, "Enter your admin email and password.", "red");
                    return;
                }

                loginBtn.disabled = true;
                loginBtn.textContent = "Logging in...";

                try {
                    const credential = await signInWithEmailAndPassword(
                        auth,
                        email,
                        password
                    );

                    if (!isAdminEmail(credential.user.email)) {
                        await signOut(auth);
                        setMessage(
                            loginMessage,
                            "This account is not an admin.",
                            "red"
                        );
                        return;
                    }

                    setMessage(loginMessage, "Login successful!", "green");
                    document.getElementById("adminPassword").value = "";
                } catch (error) {
                    console.error("Firebase login error:", error);
                    setMessage(
                        loginMessage,
                        "Login failed. Check your email and password.",
                        "red"
                    );
                } finally {
                    loginBtn.disabled = false;
                    loginBtn.textContent = "Login";
                }
            });
        }

        if (forgotPasswordBtn) {
            forgotPasswordBtn.addEventListener("click", async function () {
                const emailInput = document.getElementById("adminUsername");
                const email = emailInput ? emailInput.value.trim() : "";

                if (!email) {
                    setMessage(
                        loginMessage,
                        "Enter your admin email above, then tap Forgot password.",
                        "red"
                    );
                    if (emailInput) emailInput.focus();
                    return;
                }

                if (!isAdminEmail(email)) {
                    setMessage(
                        loginMessage,
                        "This email is not an admin account. Use the admin email you sign in with.",
                        "red"
                    );
                    return;
                }

                const originalLabel = forgotPasswordBtn.textContent;

                forgotPasswordBtn.disabled = true;
                forgotPasswordBtn.textContent = "Sending...";

                try {
                    await sendPasswordResetEmail(auth, email);

                    setMessage(
                        loginMessage,
                        "Password reset link sent to " +
                            email +
                            ". Check your inbox and spam folder.",
                        "green"
                    );
                } catch (error) {
                    console.error("Password reset error:", error);

                    if (error.code === "auth/user-not-found") {
                        setMessage(
                            loginMessage,
                            "No account found for this email.",
                            "red"
                        );
                    } else if (error.code === "auth/invalid-email") {
                        setMessage(
                            loginMessage,
                            "Enter a valid email address.",
                            "red"
                        );
                    } else if (error.code === "auth/too-many-requests") {
                        setMessage(
                            loginMessage,
                            "Too many attempts. Wait a few minutes and try again.",
                            "red"
                        );
                    } else {
                        setMessage(
                            loginMessage,
                            "Could not send the reset email. Please try again.",
                            "red"
                        );
                    }
                } finally {
                    forgotPasswordBtn.disabled = false;
                    forgotPasswordBtn.textContent = originalLabel;
                }
            });
        }

        if (logoutBtn) {
            logoutBtn.addEventListener("click", async function () {
                try {
                    await signOut(auth);
                    isAdmin = false;

                    if (unsubscribeOrders) {
                        unsubscribeOrders();
                        unsubscribeOrders = null;
                    }

                    if (unsubscribeCustomers) {
                        unsubscribeCustomers();
                        unsubscribeCustomers = null;
                    }

                    if (orderList) {
                        orderList.innerHTML =
                            '<p class="admin-order-empty">Log in as admin to load orders.</p>';
                    }

                    if (customerList) {
                        customerList.innerHTML =
                            '<p class="admin-order-empty">Log in as admin to load customers.</p>';
                    }

                    if (orderCount) {
                        orderCount.textContent = "0";
                    }

                    if (customerCount) {
                        customerCount.textContent = "0";
                    }

                    closeAllSections();
                    setMessage(loginMessage, "Logged out.", "green");
                    showLogin();
                } catch (error) {
                    console.error("Logout error:", error);
                }
            });
        }

        /* ---------- dashboard card toggles ---------- */

        setupSectionToggle(productsCard, productsSection, hideProductsBtn);
        setupSectionToggle(customersCard, customersSection, hideCustomersBtn);
        setupSectionToggle(wishlistCard, wishlistSection, hideWishlistBtn);
        setupSectionToggle(favoritesCard, favoritesSection, hideFavoritesBtn);
        setupSectionToggle(ordersCard, ordersSection, hideOrdersBtn);


         /* ---------- multiple image preview ---------- */

 
 /* ---------- multiple image preview ---------- */

if (imageInput) {
    imageInput.addEventListener("change", function () {
        resetImagePreview(false);

        const files = Array.from(imageInput.files || []);

        if (files.length === 0) return;

        try {
            files.forEach(function (file) {
                validateImageFile(file);
            });
        } catch (error) {
            setMessage(imageStatus, error.message, "red");
            imageInput.value = "";
            return;
        }

        preview.hidden = false;

        files.forEach(function (file, index) {
            const imageUrl = URL.createObjectURL(file);
            previewUrls.push(imageUrl);

            const image = document.createElement("img");
            image.src = imageUrl;
            image.alt = file.name;
            image.title =
                index === 0
                    ? "Main product photo"
                    : "Photo " + (index + 1);
            image.className =
                "admin-preview-image" + (index === 0 ? " is-main" : "");

            preview.appendChild(image);
        });

        setMessage(
            imageStatus,
            files.length +
                (files.length === 1 ? " image" : " images") +
                " selected. The first image is the main photo.",
            "green"
        );
    });
}

        /* ---------- live product count ---------- */

        onProductsChange(function () {
            const productCount = document.getElementById("productCount");

            if (productCount) {
                productCount.textContent = getProducts().length;
            }

            renderProducts();
        });

        window.addEventListener("marvique:wishlistchange", updateCounts);

        window.addEventListener("storage", function (event) {
            if (
                event.key === "marviqueWishlist" ||
                event.key === "marviqueFavorites"
            ) {
                updateCounts();
            }
        });

        /* ---------- add product ---------- */
 
/* ---------- add product ---------- */

if (addProductBtn) {
    addProductBtn.addEventListener("click", async function () {

        if (!isAdmin) {
            setMessage(
                document.getElementById("productMessage"),
                "Please log in as admin first.",
                "red"
            );
            return;
        }

        const name = document.getElementById("newProductName").value.trim();

        const description = document
            .getElementById("newProductDescription")
            .value.trim();

        const priceValue = document.getElementById("newProductPrice").value;
        const category = document.getElementById("newProductCategory").value;

        const files = Array.from(imageInput?.files || []);

        const message = document.getElementById("productMessage");

        if (!name) {
            setMessage(message, "Please enter a product name.", "red");
            return;
        }

        let price = null;

        if (priceValue !== "") {
            price = Number(priceValue);

            if (!Number.isFinite(price) || price <= 0) {
                setMessage(message, "Please enter a valid price.", "red");
                return;
            }
        }

        setBusy(true, "Saving...");
        setMessage(message, "");

        try {
            const imageUrls = [];

            if (files.length > 0) {

                if (!isCloudinaryConfigured()) {
                    throw new CloudinaryError(
                        "Cloudinary is not configured. Check cloudinary-config.js.",
                        "cloudinary/not-configured"
                    );
                }

                for (let i = 0; i < files.length; i++) {

                    const file = files[i];

                    setBusy(true, "Uploading " + (i + 1) + "/" + files.length);

                    setMessage(
                        imageStatus,
                        "Uploading image " + (i + 1) + " of " + files.length,
                        "#c8a96b"
                    );

                    const uploaded = await uploadImage(file, {
                        onProgress: function (percent) {
                            setBusy(
                                true,
                                "Image " + (i + 1) + ": " + percent + "%"
                            );
                        }
                    });

                    imageUrls.push(uploaded.url);
                }
            }

            const product = {
                id: "product-" + Date.now(),
                name: name,
                description: description,
                price: price,
                category: category,

                // First image remains the main product image
                image: imageUrls[0] || "",

                // All uploaded images
                images: imageUrls,

                createdAt: new Date().toISOString()
            };

            setBusy(true, "Saving product...");

            const result = await addProduct(product);

            document.getElementById("newProductName").value = "";
            document.getElementById("newProductDescription").value = "";
            document.getElementById("newProductPrice").value = "";

            resetImagePreview();

            if (result.savedToCloud) {
                setMessage(
                    message,
                    "Product added successfully! Images uploaded and synced to Firebase.",
                    "green"
                );
            } else {
                setMessage(
                    message,
                    "Product saved in this browser only. Firebase sync failed.",
                    "#e0b25c"
                );
            }

            updateStorageStatus();

        } catch (error) {
            console.error("Add product error:", error);

            setMessage(
                message,
                "Could not add product: " + error.message,
                "red"
            );

            if (error instanceof CloudinaryError) {
                setMessage(imageStatus, error.message, "red");
            }

        } finally {
            setBusy(false);
        }
    });
}
        /* ---------- bulk import ---------- */

        function setBulkBusy(busy, label) {
            bulkBusy = busy;

            if (bulkPreviewBtn) bulkPreviewBtn.disabled = busy;
            if (bulkClearBtn) bulkClearBtn.disabled = busy;

            if (bulkImportBtn) {
                bulkImportBtn.disabled = busy;
                bulkImportBtn.textContent = busy
                    ? label || "Importing..."
                    : "Import Products";
            }
        }

        function setBulkProgress(percent) {
            if (!bulkProgress || !bulkProgressBar) return;

            if (percent == null) {
                bulkProgress.hidden = true;
                bulkProgressBar.style.width = "0%";
                return;
            }

            bulkProgress.hidden = false;
            bulkProgressBar.style.width =
                Math.max(0, Math.min(100, percent)) + "%";
        }

        function clearBulkThumbs() {
            bulkThumbUrls.forEach(function (url) {
                URL.revokeObjectURL(url);
            });

            bulkThumbUrls = [];
        }

        function clearBulkPreview() {
            clearBulkThumbs();
            bulkPrepared = null;

            if (bulkSummary) {
                bulkSummary.innerHTML = "";
                bulkSummary.hidden = true;
            }

            if (bulkPreviewList) {
                bulkPreviewList.innerHTML = "";
            }

            if (bulkUnmatched) {
                bulkUnmatched.innerHTML = "";
                bulkUnmatched.hidden = true;
            }
        }

        function resetBulk() {
            clearBulkPreview();

            bulkDataText = "";
            bulkDataName = "";

            if (bulkDataFile) bulkDataFile.value = "";
            if (bulkImageFiles) bulkImageFiles.value = "";

            setBulkProgress(null);
            setMessage(bulkMessage, "");
        }

        function getBulkImageFiles() {
            return Array.from((bulkImageFiles && bulkImageFiles.files) || []);
        }

        function readBulkDataFile() {
            const file =
                bulkDataFile && bulkDataFile.files
                    ? bulkDataFile.files[0]
                    : null;

            if (!file) {
                return Promise.resolve(false);
            }

            if (bulkDataName === file.name && bulkDataText) {
                return Promise.resolve(true);
            }

            return file
                .text()
                .then(function (text) {
                    bulkDataText = text;
                    bulkDataName = file.name;
                    return true;
                })
                .catch(function (error) {
                    setMessage(
                        bulkMessage,
                        "Could not read the data file: " + error.message,
                        "red"
                    );
                    return false;
                });
        }

        function renderBulkPreview(result) {
            if (!bulkPreviewList) return;

            const existing = getProducts();
            const existingById = new Map();

            existing.forEach(function (product) {
                existingById.set(product.id, product);
            });

            if (bulkSummary) {
                bulkSummary.innerHTML = "";

                let matchedFiles = 0;

                result.products.forEach(function (product) {
                    matchedFiles += product._files.length;
                });

                const badges = [
                    result.products.length +
                        (result.products.length === 1 ? " product" : " products"),
                    result.totalRows +
                        (result.totalRows === 1 ? " row" : " rows"),
                    matchedFiles +
                        (matchedFiles === 1
                            ? " image matched"
                            : " images matched")
                ];

                if (result.unmatchedFiles.length) {
                    badges.push(
                        result.unmatchedFiles.length + " unmatched"
                    );
                }

                if (result.skippedRows) {
                    badges.push(result.skippedRows + " rows skipped");
                }

                badges.forEach(function (text, index) {
                    const badge = document.createElement("span");
                    badge.className =
                        "admin-bulk-badge" +
                        (index >= 3 ? " admin-bulk-badge--warn" : "");
                    badge.textContent = text;
                    bulkSummary.appendChild(badge);
                });

                bulkSummary.hidden = false;
            }

            result.products.forEach(function (product) {
                const row = document.createElement("div");
                row.className = "admin-bulk-row";

                const head = document.createElement("div");
                head.className = "admin-bulk-row-head";

                const title = document.createElement("strong");
                title.textContent = product.name;
                head.appendChild(title);

                const isUpdate = existingById.has(product.id);
                const status = document.createElement("span");
                status.className =
                    "admin-bulk-badge" +
                    (isUpdate ? " admin-bulk-badge--warn" : "");
                status.textContent = isUpdate ? "Updates existing" : "New";
                head.appendChild(status);

                row.appendChild(head);

                const meta = document.createElement("p");
                meta.className = "admin-bulk-row-meta";

                const metaParts = [
                    "ID: " + product.id,
                    product.category,
                    formatPrice(product.price),
                    [product.finish, product.size]
                        .filter(Boolean)
                        .join(" · ")
                ].filter(Boolean);

                meta.textContent = metaParts.join(" · ");
                row.appendChild(meta);

                const urlCount = product.images.length;
                const fileCount = product._files.length;
                const imageBits = [];

                if (urlCount) {
                    imageBits.push(
                        urlCount +
                            (urlCount === 1 ? " image URL" : " image URLs")
                    );
                }

                if (fileCount) {
                    imageBits.push(
                        fileCount +
                            (fileCount === 1
                                ? " file to upload"
                                : " files to upload")
                    );
                }

                const filesLine = document.createElement("p");
                filesLine.className = "admin-bulk-row-files";
                filesLine.textContent = imageBits.length
                    ? imageBits.join(" + ")
                    : "No images — will use a placeholder";
                row.appendChild(filesLine);

                if (fileCount) {
                    const thumbs = document.createElement("div");
                    thumbs.className = "admin-bulk-thumbs";

                    product._files.slice(0, 8).forEach(function (file) {
                        const objectUrl = URL.createObjectURL(file);
                        bulkThumbUrls.push(objectUrl);

                        const img = document.createElement("img");
                        img.src = objectUrl;
                        img.alt = file.name;
                        img.title = file.name;
                        img.loading = "lazy";

                        thumbs.appendChild(img);
                    });

                    row.appendChild(thumbs);
                }

                bulkPreviewList.appendChild(row);
            });

            if (bulkUnmatched) {
                bulkUnmatched.innerHTML = "";

                if (result.unmatchedFiles.length) {
                    const heading = document.createElement("h4");
                    heading.textContent =
                        "Unmatched images (" +
                        result.unmatchedFiles.length +
                        ")";

                    const list = document.createElement("ul");

                    result.unmatchedFiles.forEach(function (file) {
                        const item = document.createElement("li");
                        item.textContent = file.name;
                        list.appendChild(item);
                    });

                    bulkUnmatched.append(heading, list);
                    bulkUnmatched.hidden = false;
                } else {
                    bulkUnmatched.hidden = true;
                }
            }
        }

        function buildBulkPreview() {
            if (
                !bulkDataFile ||
                !bulkDataFile.files ||
                !bulkDataFile.files.length
            ) {
                setMessage(
                    bulkMessage,
                    "Choose a CSV or JSON product data file first.",
                    "red"
                );
                return Promise.resolve(false);
            }

            return readBulkDataFile().then(function (ok) {
                if (!ok) return false;

                clearBulkPreview();

                const result = prepareBulkImport(
                    bulkDataText,
                    bulkDataName,
                    getBulkImageFiles()
                );

                if (!result.products.length) {
                    setMessage(
                        bulkMessage,
                        "No products found. Check the column names and try again.",
                        "red"
                    );
                    return false;
                }

                bulkPrepared = result;
                renderBulkPreview(result);

                setMessage(
                    bulkMessage,
                    result.products.length +
                        (result.products.length === 1
                            ? " product is"
                            : " products are") +
                        " ready to import.",
                    "green"
                );

                return true;
            });
        }

        function downloadBulkTemplate() {
            const blob = new Blob([BULK_TEMPLATE_CSV], {
                type: "text/csv;charset=utf-8"
            });

            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");

            link.href = url;
            link.download = "marvique-products-template.csv";
            document.body.appendChild(link);
            link.click();
            link.remove();

            window.setTimeout(function () {
                URL.revokeObjectURL(url);
            }, 1000);

            setMessage(bulkMessage, "CSV template downloaded.", "green");
        }

        function runBulkImport() {
            if (bulkBusy) return Promise.resolve();

            if (!isAdmin) {
                setMessage(
                    bulkMessage,
                    "Please log in as admin first.",
                    "red"
                );
                return Promise.resolve();
            }

            const previewPromise = bulkPrepared
                ? Promise.resolve(true)
                : buildBulkPreview();

            return previewPromise.then(function (ready) {
                if (!ready || !bulkPrepared) return;

                const prepared = bulkPrepared;
                const updateExisting =
                    !bulkUpdateExisting || bulkUpdateExisting.checked;

                const existing = getProducts();
                const existingById = new Map();

                existing.forEach(function (product) {
                    existingById.set(product.id, product);
                });

                if (!updateExisting) {
                    const collisions = prepared.products.filter(
                        function (product) {
                            return existingById.has(product.id);
                        }
                    );

                    if (
                        collisions.length &&
                        !window.confirm(
                            collisions.length +
                                " product(s) already exist and will be skipped. Continue?"
                        )
                    ) {
                        return;
                    }
                }

                const needsUploads = prepared.products.some(function (
                    product
                ) {
                    return product._files.length > 0;
                });

                if (needsUploads && !isCloudinaryConfigured()) {
                    setMessage(
                        bulkMessage,
                        "Cloudinary is not configured, so local images cannot be uploaded. Check cloudinary-config.js.",
                        "red"
                    );
                    return;
                }

                const totalFiles = prepared.products.reduce(function (
                    sum,
                    product
                ) {
                    return sum + product._files.length;
                },
                0);

                let doneFiles = 0;
                let saved = 0;
                let skipped = 0;
                let failed = 0;
                const failures = [];

                setBulkBusy(true, "Importing...");
                setBulkProgress(0);
                setMessage(
                    bulkMessage,
                    "Starting import...",
                    "#c8a96b"
                );

                function importNext(index) {
                    if (index >= prepared.products.length) {
                        return Promise.resolve();
                    }

                    const item = prepared.products[index];
                    const exists = existingById.has(item.id);

                    if (exists && !updateExisting) {
                        skipped++;
                        return importNext(index + 1);
                    }

                    setMessage(
                        bulkMessage,
                        "Importing " +
                            (index + 1) +
                            " of " +
                            prepared.products.length +
                            ": " +
                            item.name,
                        "#c8a96b"
                    );

                    const uploadedUrls = [];

                    function uploadNext(fileIndex) {
                        if (fileIndex >= item._files.length) {
                            return Promise.resolve();
                        }

                        const file = item._files[fileIndex];

                        return uploadImage(file, {
                            onProgress: function (percent) {
                                const overall = totalFiles
                                    ? ((doneFiles + percent / 100) /
                                          totalFiles) *
                                      100
                                    : 0;

                                setBulkProgress(overall);
                            }
                        }).then(function (uploaded) {
                            uploadedUrls.push(uploaded.url);
                            doneFiles++;

                            setBulkProgress(
                                totalFiles
                                    ? (doneFiles / totalFiles) * 100
                                    : 100
                            );

                            return uploadNext(fileIndex + 1);
                        });
                    }

                    return uploadNext(0)
                        .then(function () {
                            const images = item.images.concat(uploadedUrls);
                            const previous = exists
                                ? existingById.get(item.id)
                                : null;

                            const product = {
                                id: item.id,
                                name: item.name,
                                description: item.description,
                                category: item.category,
                                price: item.price,
                                finish: item.finish,
                                size: item.size,
                                quantity: item.quantity,
                                boxes: item.boxes,
                                image:
                                    images[0] ||
                                    (previous && previous.image) ||
                                    "",
                                images: images,
                                createdAt:
                                    (previous && previous.createdAt) ||
                                    new Date().toISOString()
                            };

                            return addProduct(product);
                        })
                        .then(function (result) {
                            if (result && result.error) {
                                throw result.error;
                            }

                            saved++;
                            existingById.set(item.id, { id: item.id });
                            return importNext(index + 1);
                        })
                        .catch(function (error) {
                            failed++;
                            failures.push(
                                item.name + ": " + error.message
                            );
                            console.error(
                                "Bulk import error for " + item.name + ":",
                                error
                            );
                            return importNext(index + 1);
                        });
                }

                return importNext(0)
                    .then(function () {
                        setBulkProgress(100);

                        const parts = [saved + " imported"];

                        if (skipped) parts.push(skipped + " skipped");
                        if (failed) parts.push(failed + " failed");

                        let summary =
                            "Bulk import finished — " +
                            parts.join(", ") +
                            ".";

                        if (failures.length) {
                            summary += " " + failures.slice(0, 3).join(" | ");
                        }

                        const color = failed
                            ? saved
                                ? "#e0b25c"
                                : "red"
                            : "green";

                        resetBulk();
                        setMessage(bulkMessage, summary, color);

                        setBulkBusy(false);

                        updateStorageStatus();
                        updateCounts();
                    })
                    .catch(function (error) {
                        console.error("Bulk import failed:", error);

                        setBulkBusy(false);
                        setBulkProgress(null);
                        setMessage(
                            bulkMessage,
                            "Bulk import stopped: " + error.message,
                            "red"
                        );
                    });
            });
        }

        if (bulkPreviewBtn) {
            bulkPreviewBtn.addEventListener("click", function () {
                buildBulkPreview();
            });
        }

        if (bulkImportBtn) {
            bulkImportBtn.addEventListener("click", function () {
                runBulkImport();
            });
        }

        if (bulkClearBtn) {
            bulkClearBtn.addEventListener("click", function () {
                resetBulk();
                setMessage(bulkMessage, "Bulk import cleared.", "#aaa39a");
            });
        }

        if (bulkTemplateBtn) {
            bulkTemplateBtn.addEventListener("click", downloadBulkTemplate);
        }

        if (bulkDataFile) {
            bulkDataFile.addEventListener("change", function () {
                bulkDataText = "";
                bulkDataName = "";
                clearBulkPreview();

                const file =
                    bulkDataFile.files && bulkDataFile.files[0];

                if (file) {
                    setMessage(
                        bulkMessage,
                        "Selected data file: " +
                            file.name +
                            ". Click Preview to match products.",
                        "#c8a96b"
                    );
                } else {
                    setMessage(bulkMessage, "");
                }
            });
        }

        if (bulkImageFiles) {
            bulkImageFiles.addEventListener("change", function () {
                clearBulkPreview();

                const count = getBulkImageFiles().length;

                setMessage(
                    bulkMessage,
                    count
                        ? count +
                              (count === 1 ? " image" : " images") +
                              " selected. Click Preview to match them."
                        : "",
                    "#c8a96b"
                );
            });
        }

        /* ---------- initial state ---------- */

        updateStorageStatus();
        updateCounts();

        if (getStorageMode() === "local") {
            initProducts().then(updateStorageStatus);
        }
    }
});
