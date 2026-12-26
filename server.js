require("dotenv").config();
const express = require("express");
const cors = require("cors");
const morgan = require("morgan");
const fs = require("fs");
const path = require("path");
const os = require("os");
const PDFDocument = require("pdfkit");
const { v4: uuidv4 } = require("uuid");
const mongoose = require("mongoose");

// ---------- MONGOOSE MODELS ----------
const Booking = require("./Booking");
const C2CRequest = require("./C2CRequest");
const CscBooking = require("./CscBooking");
const ContactMessage = require("./ContactMessage");
const Product = require("./Product");
const CCTV = require("./CCTV");
const Quotation = require("./Quotation");
const Setting = require("./settings");

const app = express();
const PORT = process.env.PORT || 10000;

// ---------- MONGODB CONNECTION ----------
function maskUri(uri) {
  if (!uri) return "";
  try {
    return uri.replace(/\/\/([^:]+):([^@]+)@/, "//$1:***@");
  } catch {
    return uri;
  }
}

let dbConnectPromise = null;
async function ensureDb() {
  if (!process.env.MONGODB_URI) return false;
  if (mongoose.connection.readyState === 1) return true;
  if (!dbConnectPromise) {
    dbConnectPromise = mongoose
      .connect(process.env.MONGODB_URI, { bufferCommands: false, serverSelectionTimeoutMS: 10000 })
      .then(() => {
        console.log("MongoDB Connected");
        return true;
      })
      .catch((err) => {
        dbConnectPromise = null;
        console.error("MongoDB Error:", err && err.message ? err.message : err);
        throw err;
      });
  }
  return dbConnectPromise;
}

if (!process.env.MONGODB_URI) {
  console.error("MONGODB_URI is not set in environment variables");
} else {
  console.log("MONGODB_URI preview:", maskUri(process.env.MONGODB_URI).slice(0, 120));
  ensureDb().catch(() => {});
}

// ---------- MIDDLEWARE ----------
app.use(cors());
app.use(express.json({ limit: "10mb" }));
app.use(morgan("dev"));

// Ensure MongoDB connection is ready before any /api/* route on serverless cold starts
app.use("/api", async (req, res, next) => {
  if (req.path === "/health") return next();
  try {
    await ensureDb();
    next();
  } catch (err) {
    return res.status(503).json({ success: false, message: "Database connection failed. Check MONGODB_URI on Vercel." });
  }
});

// ---------- EXPLICIT SAFE FRONTEND ROUTES ----------
// Intentionally avoid express.static(__dirname) so .env, server.js, and backend files are never exposed.
const publicDir = fs.existsSync(path.join(__dirname, "public")) ? path.join(__dirname, "public") : __dirname;

const safeFiles = {
  "/": "index.html",
  "/index.html": "index.html",
  "/cctvs": "cctvs.html",
  "/cctvs.html": "cctvs.html",
  "/track": "track.html",
  "/track.html": "track.html",
  "/admin": "admin.html",
  "/admin.html": "admin.html",
  "/admin-product": "admin_product.html",
  "/admin_product.html": "admin_product.html",
  "/styles.css": "styles.css",
  "/sitemap.xml": "sitemap.xml",
  "/robots.txt": "robots.txt",
};

function resolveSafeFile(file) {
  const inPublic = path.join(__dirname, "public", file);
  if (fs.existsSync(inPublic)) return inPublic;
  return path.join(__dirname, file);
}

Object.entries(safeFiles).forEach(([route, file]) => {
  app.get(route, (req, res) => {
    res.set("Cache-Control", "no-store, no-cache, must-revalidate");
    res.sendFile(resolveSafeFile(file));
  });
});

// ---------- SAFE IMAGE ASSETS ----------
const imagesDir = fs.existsSync(path.join(__dirname, "public", "images"))
  ? path.join(__dirname, "public", "images")
  : path.join(__dirname, "images");
app.use("/images", express.static(imagesDir, { dotfiles: "ignore", index: false }));

// ---------- PDFs (safe for serverless) ----------
const pdfsBase = path.join(os.tmpdir(), "super-computers-pdfs");
app.use("/pdfs", express.static(pdfsBase));

// ---------- ADMIN WHATSAPP ALERTS ----------
const ADMIN_WHATSAPP = String(process.env.ADMIN_WHATSAPP || "918495098948").replace(/\D/g, "");

function buildWhatsAppUrl(message) {
  return `https://api.whatsapp.com/send?phone=${ADMIN_WHATSAPP}&text=${encodeURIComponent(String(message || ""))}`;
}

// Optional zero-click server-side WhatsApp push (works with CallMeBot or Meta Cloud API; no extra packages needed).
async function sendAdminWhatsAppAlert(message) {
  try {
    // Option A: CallMeBot (free personal WhatsApp bot)
    if (process.env.CALLMEBOT_PHONE && process.env.CALLMEBOT_APIKEY) {
      const phone = encodeURIComponent(process.env.CALLMEBOT_PHONE);
      const key = encodeURIComponent(process.env.CALLMEBOT_APIKEY);
      const text = encodeURIComponent(message);
      await fetch(`https://api.callmebot.com/whatsapp.php?phone=${phone}&text=${text}&apikey=${key}`);
      return true;
    }

    // Option B: Meta WhatsApp Cloud API
    if (process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID) {
      await fetch(`https://graph.facebook.com/v20.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: ADMIN_WHATSAPP,
          type: "text",
          text: { body: message },
        }),
      });
      return true;
    }
  } catch (err) {
    console.error("WhatsApp auto-alert error:", err && err.message ? err.message : err);
  }
  return false;
}

const fmtINR = (x) => "₹" + Number(x || 0).toLocaleString("en-IN");

// Convert integer amount to Indian Rupees words (matching Vyapar format)
function amountToIndianWords(num) {
  const n = Math.round(Number(num || 0));
  if (n <= 0) return "Zero Rupees only";
  const ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten",
    "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  const two = (v) => (v < 20 ? ones[v] : tens[Math.floor(v / 10)] + (v % 10 ? " " + ones[v % 10] : ""));
  const three = (v) => (v >= 100 ? ones[Math.floor(v / 100)] + " Hundred" + (v % 100 ? " and " + two(v % 100) : "") : two(v));
  let rem = n;
  const parts = [];
  if (rem >= 10000000) { parts.push(three(Math.floor(rem / 10000000)) + " Crore"); rem %= 10000000; }
  if (rem >= 100000) { parts.push(two(Math.floor(rem / 100000)) + " Lakh"); rem %= 100000; }
  if (rem >= 1000) { parts.push(two(Math.floor(rem / 1000)) + " Thousand"); rem %= 1000; }
  if (rem > 0) parts.push(three(rem));
  return parts.join(" ").replace(/\s+/g, " ").trim() + " Rupees only";
}

function normalizeQuotationItems(rawItems) {
  if (!Array.isArray(rawItems)) return [];
  return rawItems
    .filter((it) => it && String(it.name || it.title || "").trim())
    .map((it) => {
      const qty = Math.max(0, Number(it.qty || 0));
      const unitPrice = Math.max(0, Number(it.unitPrice ?? it.price ?? 0));
      return {
        name: String(it.name || it.title).trim(),
        hsn: String(it.hsn || "").trim(),
        qty,
        unitPrice,
        amount: Math.round(qty * unitPrice * 100) / 100,
      };
    });
}

// Normalize image URLs to allow https://, safe local /images/..., or compressed data:image/... URIs
function sanitizeImageUrl(url) {
  const val = String(url || "").trim();
  if (!val) return "";
  if (/^https?:\/\//i.test(val)) return val;
  if (/^\/?images\/[A-Za-z0-9._-]+$/i.test(val)) return val.startsWith("/") ? val : "/" + val;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(val)) return val;
  return "";
}

function parseSpecs(specs) {
  if (Array.isArray(specs)) {
    return specs.map((s) => String(s || "").trim()).filter(Boolean).slice(0, 20);
  }
  if (typeof specs === "string") {
    return specs
      .split(/\r?\n|,/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 20);
  }
  return [];
}

// ---------- HEALTH ----------
app.get("/api/health", (req, res) => {
  res.json({ ok: true, message: "Super Computers API running" });
});

// =====================================================
// 1) CUSTOMER-FACING ROUTES
// =====================================================

app.get("/api/products", async (req, res) => {
  try {
    const items = await Product.find({ hideProduct: { $ne: true } })
      .sort({ category: 1, title: 1 })
      .lean();
    res.json({ success: true, items });
  } catch (err) {
    console.error("Products error:", err);
    res.status(500).json({ success: false, message: "Server error while loading products" });
  }
});

// PUBLIC CCTV CATALOG (ordered by admin priority: 1 = highest)
app.get("/api/cctvs", async (req, res) => {
  try {
    const filter = { isVisible: { $ne: false } };
    const type = String(req.query.type || "").trim().toLowerCase();
    const validTypes = ["dome", "bullet", "ptz", "wifi", "nvr_dvr", "kit", "accessory"];
    if (type && type !== "all" && validTypes.includes(type)) {
      filter.cameraType = type;
    }

    const q = String(req.query.q || "").trim();
    if (q) {
      const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      filter.$or = [
        { title: rx },
        { brand: rx },
        { modelCode: rx },
        { resolution: rx },
        { description: rx },
      ];
    }

    const items = await CCTV.find(filter)
      .sort({ priority: 1, featured: -1, createdAt: -1 })
      .lean();

    res.json({ success: true, items });
  } catch (err) {
    console.error("CCTVs error:", err);
    res.status(500).json({ success: false, message: "Server error while loading CCTV catalog" });
  }
});

app.post("/api/book", async (req, res) => {
  try {
    const { device_type, date_slot, description, contact_phone } = req.body || {};
    if (!device_type || !date_slot || !description || !contact_phone) {
      return res.status(400).json({ success: false, message: "Missing fields" });
    }

    const id = "TF" + new Date().getFullYear() + "-" + uuidv4().slice(0, 8).toUpperCase();

    const booking = {
      id,
      deviceType: String(device_type).trim(),
      dateSlot: String(date_slot).trim(),
      description: String(description).trim(),
      contactPhone: String(contact_phone).trim(),
      status: "Pending",
      estimate: null,
      finalAmount: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    await Booking.create(booking);
    const waText =
      `New Repair / CCTV Booking — Super Computers\n\n` +
      `Ticket ID: ${id}\n` +
      `Device / Service: ${booking.deviceType}\n` +
      `Preferred Date: ${booking.dateSlot}\n` +
      `Phone: ${booking.contactPhone}\n` +
      `Details: ${booking.description}`;
    sendAdminWhatsAppAlert(waText);
    res.json({
      success: true,
      message: `Booking created with Ticket ID: ${id}`,
      bookingId: id,
      whatsappUrl: buildWhatsAppUrl(waText),
    });
  } catch (err) {
    console.error("Book error:", err);
    res.status(500).json({ success: false, message: "Server error while booking" });
  }
});

app.get("/api/track", async (req, res) => {
  try {
    const query = (req.query.phone || "").trim();
    if (!query) {
      return res.status(400).json({ success: false, message: "Phone or Ticket ID required" });
    }

    let booking;
    if (/^TF\d{4}-/i.test(query)) {
      booking = await Booking.findOne({ id: query.toUpperCase() }).lean();
    } else {
      booking = await Booking.findOne({ contactPhone: query }).sort({ createdAt: -1 }).lean();
    }

    if (!booking) return res.json({ success: false, message: "No booking found" });

    res.json({ success: true, booking });
  } catch (err) {
    console.error("Track error:", err);
    res.status(500).json({ success: false, message: "Server error while tracking" });
  }
});

app.post("/api/c2c", async (req, res) => {
  try {
    const { c2c_brand, c2c_amount, c2c_name, c2c_phone } = req.body || {};
    if (!c2c_brand || !c2c_amount || !c2c_name || !c2c_phone) {
      return res.status(400).json({ success: false, message: "Missing fields" });
    }

    const id = "C2C-" + uuidv4().slice(0, 8).toUpperCase();
    const request = {
      id,
      brand: String(c2c_brand).trim(),
      amount: Number(c2c_amount),
      name: String(c2c_name).trim(),
      phone: String(c2c_phone).trim(),
      createdAt: new Date(),
    };

    await C2CRequest.create(request);
    const waText =
      `New Card-to-Cash Request — Super Computers\n\n` +
      `Ref ID: ${id}\n` +
      `Brand: ${request.brand}\n` +
      `Amount: ${fmtINR(request.amount)}\n` +
      `Name: ${request.name}\n` +
      `Phone: ${request.phone}`;
    sendAdminWhatsAppAlert(waText);
    res.json({
      success: true,
      refId: id,
      message: `Card-to-Cash slot requested. Reference ID: ${id}`,
      whatsappUrl: buildWhatsAppUrl(waText),
    });
  } catch (err) {
    console.error("C2C error:", err);
    res.status(500).json({ success: false, message: "Server error while C2C" });
  }
});

app.post("/api/csc-booking", async (req, res) => {
  try {
    const { service, date, name, phone, notes } = req.body || {};
    if (!service || !date || !name || !phone) {
      return res.status(400).json({ success: false, message: "Missing fields" });
    }

    const id = "CSC-" + uuidv4().slice(0, 8).toUpperCase();
    const entry = {
      id,
      service: String(service).trim(),
      date: String(date).trim(),
      name: String(name).trim(),
      phone: String(phone).trim(),
      notes: String(notes || "").trim(),
      createdAt: new Date(),
    };

    await CscBooking.create(entry);
    const waText =
      `New CSC Digital Seva Appointment — Super Computers\n\n` +
      `Token: ${id}\n` +
      `Service: ${entry.service}\n` +
      `Date & Time: ${entry.date}\n` +
      `Name: ${entry.name}\n` +
      `Phone: ${entry.phone}` +
      (entry.notes ? `\nNotes: ${entry.notes}` : "");
    sendAdminWhatsAppAlert(waText);
    res.json({
      success: true,
      token: id,
      message: `CSC appointment confirmed. Token: ${id}`,
      whatsappUrl: buildWhatsAppUrl(waText),
    });
  } catch (err) {
    console.error("CSC booking error:", err);
    res.status(500).json({ success: false, message: "Server error while CSC" });
  }
});

app.post("/api/contact", async (req, res) => {
  try {
    const { c_name, c_email, c_phone, c_subject, c_message } = req.body || {};
    if (!c_name || !c_email || !c_subject || !c_message) {
      return res.status(400).json({ success: false, message: "Missing fields" });
    }

    const id = "CT-" + uuidv4().slice(0, 8).toUpperCase();
    const msg = {
      id,
      name: String(c_name).trim(),
      email: String(c_email).trim(),
      phone: String(c_phone || "").trim(),
      subject: String(c_subject).trim(),
      message: String(c_message).trim(),
      createdAt: new Date(),
    };

    await ContactMessage.create(msg);
    const waText =
      `New Website Inquiry — Super Computers\n\n` +
      `Ref ID: ${id}\n` +
      `Name: ${msg.name}\n` +
      `Email: ${msg.email}\n` +
      `Phone: ${msg.phone || "N/A"}\n` +
      `Subject: ${msg.subject}\n` +
      `Message: ${msg.message}`;
    sendAdminWhatsAppAlert(waText);
    res.json({
      success: true,
      refId: id,
      message: `Message received. Reference ID: ${id}`,
      whatsappUrl: buildWhatsAppUrl(waText),
    });
  } catch (err) {
    console.error("Contact error:", err);
    res.status(500).json({ success: false, message: "Server error while contact" });
  }
});

const DEFAULT_C2C_RATES = {
  VISA: 2,
  MASTERCARD: 2.3,
  RUPAY: 2.3,
  note: "Instant payout with valid KYC.",
};

async function getC2cRates() {
  try {
    const doc = await Setting.findOne({ key: "c2c_rates" }).lean();
    if (doc && doc.text) {
      const parsed = JSON.parse(doc.text);
      return {
        VISA: Number.isFinite(Number(parsed.VISA)) ? Number(parsed.VISA) : DEFAULT_C2C_RATES.VISA,
        MASTERCARD: Number.isFinite(Number(parsed.MASTERCARD)) ? Number(parsed.MASTERCARD) : DEFAULT_C2C_RATES.MASTERCARD,
        RUPAY: Number.isFinite(Number(parsed.RUPAY)) ? Number(parsed.RUPAY) : DEFAULT_C2C_RATES.RUPAY,
        note: typeof parsed.note === "string" ? parsed.note : DEFAULT_C2C_RATES.note,
      };
    }
  } catch (err) {
    console.error("Load C2C rates error:", err && err.message ? err.message : err);
  }
  return { ...DEFAULT_C2C_RATES };
}

// PUBLIC CARD-TO-CASH RATES
app.get("/api/c2c-rates", async (req, res) => {
  const rates = await getC2cRates();
  res.json({ success: true, rates });
});

// ADMIN UPDATE CARD-TO-CASH RATES
app.patch("/api/admin/c2c-rates", checkAdminKey, async (req, res) => {
  try {
    const b = req.body || {};
    const clampRate = (v, fallback) => {
      const n = Number(v);
      if (!Number.isFinite(n)) return fallback;
      return Math.round(Math.min(25, Math.max(0, n)) * 100) / 100;
    };
    const current = await getC2cRates();
    const next = {
      VISA: typeof b.VISA !== "undefined" ? clampRate(b.VISA, current.VISA) : current.VISA,
      MASTERCARD: typeof b.MASTERCARD !== "undefined" ? clampRate(b.MASTERCARD, current.MASTERCARD) : current.MASTERCARD,
      RUPAY: typeof b.RUPAY !== "undefined" ? clampRate(b.RUPAY, current.RUPAY) : current.RUPAY,
      note: typeof b.note === "string" ? b.note.trim() : current.note,
    };
    await Setting.findOneAndUpdate(
      { key: "c2c_rates" },
      { key: "c2c_rates", text: JSON.stringify(next), updatedAt: new Date() },
      { upsert: true, new: true }
    );
    res.json({ success: true, rates: next });
  } catch (err) {
    console.error("Update C2C rates error:", err);
    res.status(500).json({ success: false, message: "Server error while updating card charges." });
  }
});

// ---------- ATOMIC AUTO-INCREMENTING INVOICE / QUOTATION COUNTER ----------
// Starts after #31 (existing Vyapar bill) so the first generated number is #32, then #33, #34...
const INVOICE_COUNTER_KEY = "invoice_counter";
const INVOICE_BASE_NUMBER = 31;

async function getHighestExistingInvoiceNo() {
  try {
    const docs = await Quotation.find({}, { invoiceNo: 1 }).lean();
    let maxNo = INVOICE_BASE_NUMBER;
    for (const d of docs) {
      const parsed = parseInt(String(d.invoiceNo || "").replace(/[^0-9]/g, ""), 10);
      if (Number.isFinite(parsed) && parsed > maxNo) maxNo = parsed;
    }
    return maxNo;
  } catch {
    return INVOICE_BASE_NUMBER;
  }
}

async function peekNextInvoiceNo() {
  const existingMax = await getHighestExistingInvoiceNo();
  const counterDoc = await Setting.findOne({ key: INVOICE_COUNTER_KEY }).lean();
  const stored = counterDoc && Number.isFinite(Number(counterDoc.numValue)) ? Number(counterDoc.numValue) : 0;
  return String(Math.max(stored, existingMax) + 1);
}

async function allocateNextInvoiceNo() {
  // Ensure counter doc is at least as high as any existing invoice number in DB
  const existingMax = await getHighestExistingInvoiceNo();
  await Setting.findOneAndUpdate(
    { key: INVOICE_COUNTER_KEY },
    { $max: { numValue: existingMax }, $set: { updatedAt: new Date() } },
    { upsert: true }
  );
  // Atomically increment by 1 — guaranteed unique across concurrent requests & deletions
  const updated = await Setting.findOneAndUpdate(
    { key: INVOICE_COUNTER_KEY },
    { $inc: { numValue: 1 }, $set: { updatedAt: new Date() } },
    { new: true, upsert: true }
  );
  return String(updated.numValue);
}

// PUBLIC QUOTATION REQUEST (saves to Admin Portal + alerts Admin WhatsApp)
app.post("/api/quotations", async (req, res) => {
  try {
    const body = req.body || {};
    const customerName = String(body.customerName || "").trim();
    const customerPhone = String(body.customerPhone || "").trim();
    if (!customerName || !customerPhone) {
      return res.status(400).json({ success: false, message: "Name and phone number are required." });
    }

    const items = normalizeQuotationItems(body.items);
    const totalQty = items.reduce((s, x) => s + x.qty, 0);
    const subTotal = items.reduce((s, x) => s + x.amount, 0);
    const nextInvoiceNo = await allocateNextInvoiceNo();
    const id = "QT-" + new Date().getFullYear() + "-" + uuidv4().slice(0, 6).toUpperCase();
    const today = new Date().toLocaleDateString("en-GB").replace(/\//g, "-");

    const doc = await Quotation.create({
      id,
      invoiceNo: nextInvoiceNo,
      docType: "Quotation",
      date: today,
      customerName,
      customerPhone,
      customerAddress: String(body.customerAddress || "").trim(),
      customerGstin: String(body.customerGstin || "").trim().toUpperCase(),
      notes: String(body.notes || "").trim(),
      items,
      totalQty,
      subTotal,
      totalAmount: subTotal,
      received: 0,
      balance: subTotal,
      amountInWords: amountToIndianWords(subTotal),
      status: "Requested",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const itemLines = items.length
      ? items.map((x, i) => `${i + 1}. ${x.name} x ${x.qty} = ${fmtINR(x.amount)}`).join("\n")
      : "(Custom requirement — see notes)";
    const waText =
      `New Quotation Request — SUPER COMPUTERS\n\n` +
      `Quote ID: ${id}\n` +
      `Customer: ${customerName}\n` +
      `Phone: ${customerPhone}\n` +
      (doc.customerAddress ? `Address: ${doc.customerAddress}\n` : "") +
      `\nItems:\n${itemLines}\n\n` +
      `Est. Total: ${fmtINR(subTotal)}` +
      (doc.notes ? `\nNotes: ${doc.notes}` : "");
    sendAdminWhatsAppAlert(waText);

    res.json({
      success: true,
      quotationId: id,
      quotation: doc,
      message: `Quotation requested (${id}). Sent to Admin Portal — tap below to notify Admin on WhatsApp.`,
      whatsappUrl: buildWhatsAppUrl(waText),
    });
  } catch (err) {
    console.error("Quotation request error:", err);
    res.status(500).json({ success: false, message: "Server error while saving quotation request." });
  }
});

// CART → PDF (INVOICE)
app.post("/api/cart-pdf", async (req, res) => {
  const { items, subtotal, timestamp } = req.body || {};

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ success: false, message: "Cart is empty." });
  }

  try {
    await fs.promises.mkdir(pdfsBase, { recursive: true });
  } catch (err) {
    console.error("Could not create temp pdfs dir:", err);
  }

  const orderId = "ORD-" + uuidv4().slice(0, 8).toUpperCase();
  const filename = `${orderId}.pdf`;
  const filePath = path.join(pdfsBase, filename);

  try {
    const doc = new PDFDocument({ margin: 40 });
    const stream = fs.createWriteStream(filePath);
    doc.pipe(stream);

    doc.fontSize(22).text("Super Computers", { align: "center" });
    doc.moveDown(0.3);
    doc.fontSize(11).text("Galiveedu, Near ZPHS Boys High School", { align: "center" });
    doc.text("Annamyya Dist, Andhra Pradesh - 516267", { align: "center" });
    doc.text("Phone: +91 8688188948", { align: "center" });
    doc.moveDown(0.5);
    doc.moveTo(40, doc.y).lineTo(570, doc.y).stroke();
    doc.moveDown();

    doc.fontSize(14).text("Order Invoice", { align: "center" });
    doc.moveDown();

    doc.fontSize(11);
    doc.text(`Order ID : ${orderId}`);
    doc.text(`Date     : ${timestamp || new Date().toLocaleString("en-IN")}`);
    doc.moveDown();

    doc.fontSize(12).text("Items:", { underline: true });
    doc.moveDown(0.5);

    items.forEach((item, index) => {
      doc
        .fontSize(11)
        .text(
          `${index + 1}. ${item.title}  -  ${fmtINR(item.price)} x ${item.qty}  =  ${fmtINR(
            item.price * item.qty
          )}`
        );
    });

    doc.moveDown();
    doc.fontSize(13).text(`Subtotal: ${fmtINR(subtotal)}`, { align: "right" });

    doc.moveDown(2);
    doc.fontSize(10).text("Thank you for shopping with Super Computers.", { align: "center" });
    doc.text("For any support, please contact: +91 8688188948", { align: "center" });

    doc.end();

    stream.on("finish", () => {
      const pdfUrl = `${req.protocol}://${req.get("host")}/pdfs/${filename}`;
      res.json({ success: true, pdfUrl, orderId });
    });

    stream.on("error", (err) => {
      console.error("PDF stream error:", err);
      res.status(500).json({ success: false, message: "Failed to generate PDF." });
    });
  } catch (err) {
    console.error("PDF generation error:", err);
    res.status(500).json({ success: false, message: "Failed to generate PDF." });
  }
});

// =====================================================
// 2) ADMIN APIs
// =====================================================

function checkAdminKey(req, res, next) {
  const clientKey = req.headers["x-admin-key"];
  const serverKey = process.env.ADMIN_KEY;

  if (!serverKey) {
    return res.status(503).json({ success: false, message: "Server ADMIN_KEY is not configured" });
  }
  if (!clientKey || clientKey !== serverKey) {
    return res.status(401).json({ success: false, message: "Unauthorized: invalid admin key" });
  }
  next();
}

app.get("/api/admin/summary", checkAdminKey, async (req, res) => {
  try {
    const [bookingCount, c2cCount, cscCount, contactCount, productCount, cctvCount, quotationCount] = await Promise.all([
      Booking.countDocuments(),
      C2CRequest.countDocuments(),
      CscBooking.countDocuments(),
      ContactMessage.countDocuments(),
      Product.countDocuments(),
      CCTV.countDocuments(),
      Quotation.countDocuments(),
    ]);

    res.json({
      success: true,
      data: { bookingCount, c2cCount, cscCount, contactCount, productCount, cctvCount, quotationCount },
    });
  } catch (err) {
    console.error("Admin summary error:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

app.get("/api/admin/bookings", checkAdminKey, async (req, res) => {
  try {
    const bookings = await Booking.find().sort({ createdAt: -1 }).limit(300).lean();
    res.json({ success: true, bookings });
  } catch (err) {
    console.error("Admin bookings error:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

app.patch("/api/admin/bookings/:id", checkAdminKey, async (req, res) => {
  try {
    const { status, estimate, finalAmount } = req.body || {};
    const update = {};

    if (status) update.status = status;
    update.estimate = estimate === null || estimate === "" || typeof estimate === "undefined" ? null : Number(estimate);
    update.finalAmount =
      finalAmount === null || finalAmount === "" || typeof finalAmount === "undefined" ? null : Number(finalAmount);
    update.updatedAt = new Date();

    const booking = await Booking.findByIdAndUpdate(req.params.id, update, { new: true });
    if (!booking) return res.status(404).json({ success: false, message: "Booking not found" });

    res.json({ success: true, booking });
  } catch (err) {
    console.error("Admin update booking error:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

app.get("/api/admin/c2c", checkAdminKey, async (req, res) => {
  try {
    const items = await C2CRequest.find().sort({ createdAt: -1 }).limit(300).lean();
    res.json({ success: true, items });
  } catch (err) {
    console.error("Admin c2c error:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

app.get("/api/admin/csc", checkAdminKey, async (req, res) => {
  try {
    const items = await CscBooking.find().sort({ createdAt: -1 }).limit(300).lean();
    res.json({ success: true, items });
  } catch (err) {
    console.error("Admin csc error:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

app.get("/api/admin/contacts", checkAdminKey, async (req, res) => {
  try {
    const items = await ContactMessage.find().sort({ createdAt: -1 }).limit(300).lean();
    res.json({ success: true, items });
  } catch (err) {
    console.error("Admin contacts error:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// ---------- PRODUCTS ADMIN ----------
app.get("/api/admin/products", checkAdminKey, async (req, res) => {
  try {
    const items = await Product.find().sort({ category: 1, title: 1 }).lean();
    res.json({ success: true, items });
  } catch (err) {
    console.error("Admin products error:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

app.post("/api/admin/products", checkAdminKey, async (req, res) => {
  try {
    const { title, category, description, price, offerPercentage, stock, hideProduct, images, offerExpiry } =
      req.body || {};

    if (!title || !category || price === undefined || price === null || price === "") {
      return res.status(400).json({ success: false, message: "Product title, category and price are required." });
    }

    const now = new Date();
    const priceNum = Number(price);
    const offerPercentNum = Math.min(
      90,
      Math.max(0, offerPercentage === null || offerPercentage === "" || typeof offerPercentage === "undefined" ? 0 : Number(offerPercentage))
    );
    const stockNum = stock === null || stock === "" || typeof stock === "undefined" ? 0 : Number(stock);

    let offerExpiryDate = null;
    if (offerExpiry) {
      const dt = new Date(offerExpiry);
      if (!isNaN(dt.getTime())) offerExpiryDate = dt;
    }

    const imageList = (Array.isArray(images) ? images : images ? [images] : [])
      .map(sanitizeImageUrl)
      .filter(Boolean);

    const product = await Product.create({
      title: String(title).trim(),
      category: String(category).trim().toLowerCase(),
      description: String(description || "").trim(),
      price: priceNum,
      offerPercentage: offerPercentNum,
      stock: stockNum,
      hideProduct: !!hideProduct,
      images: imageList,
      offerExpiry: offerExpiryDate,
      createdAt: now,
      updatedAt: now,
      priceHistory: [{ price: priceNum, offerPercentage: offerPercentNum, changedAt: now }],
    });

    res.json({ success: true, product });
  } catch (err) {
    console.error("PRODUCT CREATE ERROR:", err);
    if (err.name === "ValidationError") {
      return res.status(400).json({ success: false, message: err.message, errors: err.errors });
    }
    res.status(500).json({ success: false, message: err.message || "Server error while saving product." });
  }
});

app.patch("/api/admin/products/:id", checkAdminKey, async (req, res) => {
  try {
    const { title, category, description, price, offerPercentage, stock, hideProduct, images, offerExpiry } =
      req.body || {};

    const product = await Product.findById(req.params.id);
    if (!product) return res.status(404).json({ success: false, message: "Product not found" });

    let priceChanged = false;

    if (typeof title !== "undefined") product.title = String(title).trim();
    if (typeof category !== "undefined") product.category = String(category).trim().toLowerCase();
    if (typeof description !== "undefined") product.description = String(description).trim();

    if (typeof price !== "undefined" && price !== "") {
      const newPrice = Number(price);
      if (product.price !== newPrice) {
        product.price = newPrice;
        priceChanged = true;
      }
    }

    if (typeof offerPercentage !== "undefined") {
      const newOffer = Math.min(90, Math.max(0, offerPercentage === "" || offerPercentage === null ? 0 : Number(offerPercentage)));
      if (product.offerPercentage !== newOffer) {
        product.offerPercentage = newOffer;
        priceChanged = true;
      }
    }

    if (typeof stock !== "undefined") product.stock = stock === "" || stock === null ? 0 : Number(stock);
    if (typeof hideProduct !== "undefined") product.hideProduct = !!hideProduct;
    if (typeof images !== "undefined") {
      product.images = (Array.isArray(images) ? images : images ? [images] : [])
        .map(sanitizeImageUrl)
        .filter(Boolean);
    }
    if (typeof offerExpiry !== "undefined") {
      if (!offerExpiry) product.offerExpiry = null;
      else {
        const dt = new Date(offerExpiry);
        if (!isNaN(dt.getTime())) product.offerExpiry = dt;
      }
    }

    if (priceChanged) {
      product.priceHistory = product.priceHistory || [];
      product.priceHistory.push({ price: product.price, offerPercentage: product.offerPercentage, changedAt: new Date() });
    }

    product.updatedAt = new Date();
    await product.save();

    res.json({ success: true, item: product });
  } catch (err) {
    console.error("PRODUCT UPDATE ERROR:", err);
    if (err.name === "ValidationError") {
      return res.status(400).json({ success: false, message: err.message, errors: err.errors });
    }
    res.status(500).json({ success: false, message: err.message || "Server error while updating product." });
  }
});

app.delete("/api/admin/products/:id", checkAdminKey, async (req, res) => {
  try {
    const deleted = await Product.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ success: false, message: "Product not found" });
    res.json({ success: true, message: "Product deleted" });
  } catch (err) {
    console.error("PRODUCT DELETE ERROR:", err);
    res.status(500).json({ success: false, message: "Server error while deleting product." });
  }
});

// ---------- CCTV ADMIN (Priority-based Upload & Ordering) ----------
app.get("/api/admin/cctvs", checkAdminKey, async (req, res) => {
  try {
    const items = await CCTV.find()
      .sort({ priority: 1, featured: -1, createdAt: -1 })
      .lean();
    res.json({ success: true, items });
  } catch (err) {
    console.error("Admin CCTVs error:", err);
    res.status(500).json({ success: false, message: "Server error while loading CCTVs" });
  }
});

app.post("/api/admin/cctvs", checkAdminKey, async (req, res) => {
  try {
    const {
      title,
      brand,
      modelCode,
      cameraType,
      resolution,
      nightVision,
      connectivity,
      price,
      offerPercentage,
      priority,
      featured,
      stock,
      isVisible,
      warranty,
      description,
      specs,
      imageUrl,
    } = req.body || {};

    if (!title || price === undefined || price === null || price === "") {
      return res.status(400).json({ success: false, message: "CCTV title and price are required." });
    }

    const now = new Date();
    const cleanImg = sanitizeImageUrl(imageUrl);
    if (imageUrl && !cleanImg) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid https:// image URL or upload a PNG/JPG/WebP image.",
      });
    }

    const item = await CCTV.create({
      title: String(title).trim(),
      brand: String(brand || "").trim(),
      modelCode: String(modelCode || "").trim(),
      cameraType: String(cameraType || "dome").trim().toLowerCase(),
      resolution: String(resolution || "").trim(),
      nightVision: String(nightVision || "").trim(),
      connectivity: String(connectivity || "").trim(),
      price: Math.max(0, Number(price)),
      offerPercentage: Math.min(90, Math.max(0, Number(offerPercentage || 0))),
      priority: Math.min(999, Math.max(1, Number(priority || 10))),
      featured: !!featured,
      stock: Math.max(0, Number(stock || 0)),
      isVisible: typeof isVisible === "undefined" ? true : !!isVisible,
      warranty: String(warranty || "2 Years Warranty").trim(),
      description: String(description || "").trim(),
      specs: parseSpecs(specs),
      imageUrl: cleanImg,
      createdAt: now,
      updatedAt: now,
    });

    res.json({ success: true, item });
  } catch (err) {
    console.error("CCTV CREATE ERROR:", err);
    if (err.name === "ValidationError") {
      return res.status(400).json({ success: false, message: err.message, errors: err.errors });
    }
    res.status(500).json({ success: false, message: err.message || "Server error while saving CCTV item." });
  }
});

// Batch reorder priorities (e.g. from Move Up / Move Down or edited priority ranks)
app.post("/api/admin/cctvs/reorder", checkAdminKey, async (req, res) => {
  try {
    const { order } = req.body || {};
    if (!Array.isArray(order) || order.length === 0) {
      return res.status(400).json({ success: false, message: "Order array is required." });
    }

    const ops = order
      .filter((entry) => entry && entry.id && mongoose.Types.ObjectId.isValid(entry.id))
      .map((entry) => ({
        updateOne: {
          filter: { _id: entry.id },
          update: {
            $set: {
              priority: Math.min(999, Math.max(1, Number(entry.priority || 10))),
              updatedAt: new Date(),
            },
          },
        },
      }));

    if (ops.length > 0) {
      await CCTV.bulkWrite(ops);
    }

    const items = await CCTV.find()
      .sort({ priority: 1, featured: -1, createdAt: -1 })
      .lean();
    res.json({ success: true, items });
  } catch (err) {
    console.error("CCTV REORDER ERROR:", err);
    res.status(500).json({ success: false, message: "Server error while reordering CCTVs." });
  }
});

app.patch("/api/admin/cctvs/:id", checkAdminKey, async (req, res) => {
  try {
    const item = await CCTV.findById(req.params.id);
    if (!item) return res.status(404).json({ success: false, message: "CCTV item not found" });

    const body = req.body || {};
    const strFields = ["title", "brand", "modelCode", "resolution", "nightVision", "connectivity", "warranty", "description"];
    strFields.forEach((f) => {
      if (typeof body[f] !== "undefined") item[f] = String(body[f] || "").trim();
    });

    if (typeof body.cameraType !== "undefined") item.cameraType = String(body.cameraType).trim().toLowerCase();
    if (typeof body.price !== "undefined" && body.price !== "") item.price = Math.max(0, Number(body.price));
    if (typeof body.offerPercentage !== "undefined") {
      item.offerPercentage = Math.min(90, Math.max(0, body.offerPercentage === "" ? 0 : Number(body.offerPercentage)));
    }
    if (typeof body.priority !== "undefined" && body.priority !== "") {
      item.priority = Math.min(999, Math.max(1, Number(body.priority)));
    }
    if (typeof body.stock !== "undefined") item.stock = Math.max(0, body.stock === "" ? 0 : Number(body.stock));
    if (typeof body.featured !== "undefined") item.featured = !!body.featured;
    if (typeof body.isVisible !== "undefined") item.isVisible = !!body.isVisible;
    if (typeof body.specs !== "undefined") item.specs = parseSpecs(body.specs);
    if (typeof body.imageUrl !== "undefined") {
      const cleanImg = sanitizeImageUrl(body.imageUrl);
      if (body.imageUrl && !cleanImg) {
        return res.status(400).json({
          success: false,
          message: "Please provide a valid https:// image URL or upload a PNG/JPG/WebP image.",
        });
      }
      item.imageUrl = cleanImg;
    }

    item.updatedAt = new Date();
    await item.save();

    res.json({ success: true, item });
  } catch (err) {
    console.error("CCTV UPDATE ERROR:", err);
    if (err.name === "ValidationError") {
      return res.status(400).json({ success: false, message: err.message, errors: err.errors });
    }
    res.status(500).json({ success: false, message: err.message || "Server error while updating CCTV item." });
  }
});

app.delete("/api/admin/cctvs/:id", checkAdminKey, async (req, res) => {
  try {
    const deleted = await CCTV.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ success: false, message: "CCTV item not found" });
    res.json({ success: true, message: "CCTV item deleted" });
  } catch (err) {
    console.error("CCTV DELETE ERROR:", err);
    res.status(500).json({ success: false, message: "Server error while deleting CCTV item." });
  }
});

// ---------- QUOTATIONS / SALES INVOICE ADMIN ----------
app.get("/api/admin/quotations/next-number", checkAdminKey, async (req, res) => {
  try {
    const nextInvoiceNo = await peekNextInvoiceNo();
    res.json({ success: true, nextInvoiceNo });
  } catch (err) {
    console.error("Next invoice number error:", err);
    res.status(500).json({ success: false, message: "Failed to calculate next invoice number" });
  }
});

app.get("/api/admin/quotations", checkAdminKey, async (req, res) => {
  try {
    const items = await Quotation.find().sort({ createdAt: -1 }).limit(300).lean();
    res.json({ success: true, items });
  } catch (err) {
    console.error("Admin quotations error:", err);
    res.status(500).json({ success: false, message: "Server error while loading quotations" });
  }
});

app.post("/api/admin/quotations", checkAdminKey, async (req, res) => {
  try {
    const body = req.body || {};
    const items = normalizeQuotationItems(body.items);
    const totalQty = items.reduce((s, x) => s + x.qty, 0);
    const subTotal = items.reduce((s, x) => s + x.amount, 0);
    const docType = ["Quotation", "Tax Invoice", "Sales Invoice"].includes(body.docType) ? body.docType : "Quotation";
    const taxRate = docType === "Tax Invoice" ? Math.min(28, Math.max(0, Number(body.taxRate || 0))) : 0;
    const taxAmount = Math.round(subTotal * taxRate) / 100;
    const totalAmount = Math.round((subTotal + taxAmount) * 100) / 100;
    const received = Math.max(0, Number(body.received || 0));
    const balance = Math.max(0, totalAmount - received);
    // Always auto-assign the next sequential invoice/quote number atomically
    const autoInvoiceNo = await allocateNextInvoiceNo();
    const id = "QT-" + new Date().getFullYear() + "-" + uuidv4().slice(0, 6).toUpperCase();
    const today = new Date().toLocaleDateString("en-GB").replace(/\//g, "-");

    const doc = await Quotation.create({
      id,
      invoiceNo: autoInvoiceNo,
      docType,
      paymentMode: String(body.paymentMode || "UPI").trim(),
      date: String(body.date || today).trim(),
      customerName: String(body.customerName || "Customer").trim(),
      customerPhone: String(body.customerPhone || "").trim(),
      customerAddress: String(body.customerAddress || "").trim(),
      customerGstin: String(body.customerGstin || "").trim().toUpperCase(),
      notes: String(body.notes || "").trim(),
      items,
      totalQty,
      subTotal,
      taxRate,
      taxAmount,
      totalAmount,
      received,
      balance,
      amountInWords: amountToIndianWords(totalAmount),
      terms: body.terms ? String(body.terms) : undefined,
      status: body.status || "Quoted",
      adminReply: String(body.adminReply || "").trim(),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    res.json({ success: true, item: doc });
  } catch (err) {
    console.error("Admin quotation create error:", err);
    res.status(500).json({ success: false, message: err.message || "Failed to create quotation" });
  }
});

app.patch("/api/admin/quotations/:id", checkAdminKey, async (req, res) => {
  try {
    const doc = await Quotation.findById(req.params.id);
    if (!doc) return res.status(404).json({ success: false, message: "Quotation not found" });
    const body = req.body || {};

    ["date", "customerName", "customerPhone", "customerAddress", "customerGstin", "notes", "terms", "adminReply", "paymentMode"].forEach((k) => {
      if (typeof body[k] !== "undefined") doc[k] = String(body[k] || "").trim();
    });
    // Preserve existing invoice number automatically; assign one only if blank
    if (!doc.invoiceNo) doc.invoiceNo = await allocateNextInvoiceNo();
    if (["Quotation", "Tax Invoice", "Sales Invoice"].includes(body.docType)) doc.docType = body.docType;
    if (body.status) doc.status = body.status;
    if (typeof body.items !== "undefined") {
      doc.items = normalizeQuotationItems(body.items);
    }
    doc.totalQty = doc.items.reduce((s, x) => s + x.qty, 0);
    doc.subTotal = doc.items.reduce((s, x) => s + x.amount, 0);
    if (typeof body.taxRate !== "undefined") {
      doc.taxRate = doc.docType === "Tax Invoice" ? Math.min(28, Math.max(0, Number(body.taxRate || 0))) : 0;
    } else if (doc.docType !== "Tax Invoice") {
      doc.taxRate = 0;
    }
    doc.taxAmount = Math.round(doc.subTotal * (doc.taxRate || 0)) / 100;
    doc.totalAmount = Math.round((doc.subTotal + doc.taxAmount) * 100) / 100;
    if (typeof body.received !== "undefined") doc.received = Math.max(0, Number(body.received || 0));
    doc.balance = Math.max(0, doc.totalAmount - (doc.received || 0));
    doc.amountInWords = amountToIndianWords(doc.totalAmount);
    doc.updatedAt = new Date();
    await doc.save();

    res.json({ success: true, item: doc });
  } catch (err) {
    console.error("Admin quotation update error:", err);
    res.status(500).json({ success: false, message: err.message || "Failed to update quotation" });
  }
});

// Generate a server-hosted official Quotation / Sales Invoice / Tax Invoice PDF (shareable URL for WhatsApp)
app.post("/api/admin/quotations/:id/pdf", checkAdminKey, async (req, res) => {
  try {
    const q = await Quotation.findById(req.params.id).lean();
    if (!q) return res.status(404).json({ success: false, message: "Quotation not found" });

    await fs.promises.mkdir(pdfsBase, { recursive: true });
    const safeType = String(q.docType || "Quotation").replace(/\s+/g, "-");
    const safeNo = String(q.invoiceNo || q.id || "DOC").replace(/[^A-Za-z0-9-_]/g, "");
    const filename = `SUPER-COMPUTERS-${safeType}-${safeNo}.pdf`;
    const filePath = path.join(pdfsBase, filename);

    const doc = new PDFDocument({ margin: 36, size: "A4" });
    const stream = fs.createWriteStream(filePath);
    doc.pipe(stream);

    doc.fontSize(15).font("Helvetica-Bold").text(q.docType || "Quotation", { align: "center" });
    doc.moveDown(0.5);
    doc.fontSize(14).font("Helvetica-Bold").text("SUPER COMPUTERS");
    doc.fontSize(9).font("Helvetica").text("13/2, Near Zphs Boys School, Beside Ganesh Centrings, Galiveedu Main Road, Galiveedu, Annamaya district");
    doc.text("Phone: 8688188948   |   Email: supercomputers8688@gmail.com   |   State: 37-Andhra Pradesh");
    doc.moveDown(0.6);
    doc.moveTo(36, doc.y).lineTo(559, doc.y).stroke();
    doc.moveDown(0.5);

    doc.fontSize(10).font("Helvetica-Bold").text(`Bill To: ${q.customerName || "Customer"}`, 36, doc.y, { continued: true });
    doc.text(`   No: ${q.invoiceNo || q.id}   Date: ${q.date || ""}`, { align: "right" });
    doc.fontSize(9).font("Helvetica").text(`Contact No: ${q.customerPhone || "-"}` + (q.customerAddress ? `   |   ${q.customerAddress}` : ""));
    if (q.customerGstin) doc.text(`GSTIN: ${q.customerGstin}`);
    if (q.paymentMode && q.docType !== "Quotation") doc.text(`Payment Mode: ${q.paymentMode}`);
    doc.moveDown(0.6);

    const yHead = doc.y;
    doc.fontSize(9).font("Helvetica-Bold");
    doc.text("#", 38, yHead, { width: 24 });
    doc.text("Item Name", 64, yHead, { width: 230 });
    doc.text("HSN", 296, yHead, { width: 55 });
    doc.text("Qty", 352, yHead, { width: 42, align: "right" });
    doc.text("Rate", 398, yHead, { width: 76, align: "right" });
    doc.text("Amount", 478, yHead, { width: 78, align: "right" });
    doc.moveDown(0.4);
    doc.moveTo(36, doc.y).lineTo(559, doc.y).stroke();

    doc.font("Helvetica").fontSize(9);
    (q.items || []).forEach((it, idx) => {
      const y = doc.y + 4;
      doc.text(String(idx + 1), 38, y, { width: 24 });
      doc.text(String(it.name || ""), 64, y, { width: 230 });
      doc.text(String(it.hsn || ""), 296, y, { width: 55 });
      doc.text(String(it.qty || 0), 352, y, { width: 42, align: "right" });
      doc.text(Number(it.unitPrice || 0).toFixed(2), 398, y, { width: 76, align: "right" });
      doc.text(Number(it.amount || (it.qty * it.unitPrice) || 0).toFixed(2), 478, y, { width: 78, align: "right" });
      doc.moveDown(0.65);
    });

    doc.moveTo(36, doc.y).lineTo(559, doc.y).stroke();
    doc.moveDown(0.5);
    doc.fontSize(10).font("Helvetica-Bold").text(`Total: Rs. ${Number(q.totalAmount || 0).toFixed(2)}`, { align: "right" });
    doc.fontSize(9).font("Helvetica").text(`Received: Rs. ${Number(q.received || 0).toFixed(2)}   |   Balance: Rs. ${Number(q.balance || 0).toFixed(2)}`, { align: "right" });
    doc.text(`Amount In Words: ${q.amountInWords || amountToIndianWords(q.totalAmount || 0)}`);
    doc.moveDown(0.8);
    doc.fontSize(8).font("Helvetica-Bold").text("Terms & Conditions:");
    doc.font("Helvetica").text(String(q.terms || ""));
    doc.moveDown(0.8);
    doc.font("Helvetica-Bold").text("Bank Details:");
    doc.font("Helvetica").text("UNION BANK OF INDIA, RAGHU MANSION, 4/1 BRODIPET GUN | A/C: 601211000000028 | IFSC: UBIN0CG7999 | Holder: SUPER COMPUTERS");
    doc.moveDown(1.2);
    doc.font("Helvetica-Bold").text("For SUPER COMPUTERS — Authorized Signatory", { align: "right" });
    doc.end();

    stream.on("finish", () => {
      const pdfUrl = `${req.protocol}://${req.get("host")}/pdfs/${filename}`;
      res.json({ success: true, pdfUrl, filename });
    });
    stream.on("error", () => res.status(500).json({ success: false, message: "PDF stream failed." }));
  } catch (err) {
    console.error("Quotation PDF error:", err);
    res.status(500).json({ success: false, message: "Failed to build PDF." });
  }
});

app.delete("/api/admin/quotations/:id", checkAdminKey, async (req, res) => {
  try {
    const deleted = await Quotation.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ success: false, message: "Quotation not found" });
    res.json({ success: true, message: "Quotation deleted" });
  } catch (err) {
    console.error("Admin quotation delete error:", err);
    res.status(500).json({ success: false, message: "Failed to delete quotation" });
  }
});

// =====================================================
// SERVER START (local/Render) & EXPORT (Vercel serverless)
// =====================================================
if (!process.env.VERCEL && require.main === module) {
  const server = app.listen(PORT, () => {
    console.log(`Super Computers backend running on port ${PORT}`);
  });

  function shutdown() {
    console.log("Shutting down server...");
    server.close(() => {
      mongoose.disconnect().finally(() => {
        process.exit(0);
      });
    });
  }

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

module.exports = app;
