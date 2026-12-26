// Run once with: node seed.js
// Seeds sample CP Plus, Hikvision & Trueview CCTV systems + shop products into MongoDB.
require("dotenv").config();
const mongoose = require("mongoose");
const CCTV = require("./CCTV");
const Product = require("./Product");

const sampleCctvs = [
  {
    title: "Hikvision 4MP ColorVu Fixed Dome Camera",
    brand: "Hikvision",
    modelCode: "DS-2CE72HFT-F",
    cameraType: "dome",
    resolution: "4MP 2K",
    nightVision: "Color Night 20m",
    connectivity: "HD Analog / PoC",
    price: 2650,
    offerPercentage: 12,
    priority: 1,
    featured: true,
    stock: 18,
    isVisible: true,
    warranty: "2 Years Warranty",
    description: "24/7 full-color imaging ideal for retail counters, entry lobbies, and indoor ceilings with crystal clarity in low light.",
    specs: ["F1.0 Super Aperture ColorVu Lens", "24/7 Full-Color Night Vision", "IP67 Weather-Resistant Housing", "Mobile App Live View Ready"],
    imageUrl: "/images/hikvision-dome.jpg",
  },
  {
    title: "CP Plus 4MP Full Color Guard+ Bullet Camera",
    brand: "CP Plus",
    modelCode: "CP-GPC-TA40L2-0360",
    cameraType: "bullet",
    resolution: "4MP 2K",
    nightVision: "Full Color 30m",
    connectivity: "HD Analog / BNC",
    price: 2490,
    offerPercentage: 10,
    priority: 2,
    featured: true,
    stock: 22,
    isVisible: true,
    warranty: "2 Years Warranty",
    description: "Durable outdoor weatherproof bullet camera engineered for gates, shop fronts, and parking zones across Indian weather.",
    specs: ["30m Warm LED Color Night Vision", "IP67 Dust & Rain Protection", "Built-in Mic Audio Support", "3.6mm Wide-Angle Lens"],
    imageUrl: "/images/cpplus-bullet.jpg",
  },
  {
    title: "Trueview 3MP 4G Smart Outdoor PTZ Camera",
    brand: "Trueview",
    modelCode: "T18120-A",
    cameraType: "ptz",
    resolution: "3MP Full HD+",
    nightVision: "Dual Light 30m",
    connectivity: "4G SIM / Wi-Fi",
    price: 4999,
    offerPercentage: 15,
    priority: 3,
    featured: true,
    stock: 12,
    isVisible: true,
    warranty: "2 Years Warranty",
    description: "Pan-tilt 360° smart camera with SIM connectivity, two-way audio, and motion tracking — no broadband required.",
    specs: ["Works on Any 4G SIM Card", "355° Pan / 90° Tilt Auto Tracking", "Two-Way Voice Intercom", "Human Detection Phone Alerts"],
    imageUrl: "/images/trueview-ptz.jpg",
  },
  {
    title: "Hikvision 4-Camera Complete HD Surveillance Kit",
    brand: "Hikvision",
    modelCode: "HK-4CH-PRO-KIT",
    cameraType: "kit",
    resolution: "2MP Full HD",
    nightVision: "Smart IR 25m",
    connectivity: "4-Ch DVR Kit",
    price: 11999,
    offerPercentage: 10,
    priority: 4,
    featured: false,
    stock: 8,
    isVisible: true,
    warranty: "2 Years Warranty",
    description: "Complete turnkey package with 2 Dome + 2 Bullet cameras, 4-channel DVR, power supply, and mobile app configuration.",
    specs: ["2 Dome + 2 Bullet Weatherproof Cameras", "4-Channel H.265+ DVR Recorder", "SMPS Power Supply & Connectors", "Remote Phone & TV Playback"],
    imageUrl: "/images/hikvision-kit.jpg",
  },
  {
    title: "Trueview 2MP Indoor Smart Wi-Fi Pan-Tilt Camera",
    brand: "Trueview",
    modelCode: "T18057-I",
    cameraType: "wifi",
    resolution: "2MP 1080p",
    nightVision: "IR Night 10m",
    connectivity: "Wi-Fi 2.4GHz",
    price: 2150,
    offerPercentage: 14,
    priority: 5,
    featured: false,
    stock: 20,
    isVisible: true,
    warranty: "1 Year Warranty",
    description: "Minimal indoor smart camera for homes, kids' rooms, and small offices with instant phone alerts and SD card recording.",
    specs: ["Two-Way Audio Talkback", "Motion Detection Instant Alerts", "Supports up to 256GB MicroSD", "Easy 5-Minute App Setup"],
    imageUrl: "/images/trueview-wifi.jpg",
  },
  {
    title: "CP Plus 8-Channel 4K PoE NVR Recorder",
    brand: "CP Plus",
    modelCode: "CP-UNR-4K4082-P8",
    cameraType: "nvr_dvr",
    resolution: "Up to 8MP 4K",
    nightVision: "Camera Dependent",
    connectivity: "8-Port PoE IP",
    price: 8990,
    offerPercentage: 8,
    priority: 6,
    featured: false,
    stock: 6,
    isVisible: true,
    warranty: "2 Years Warranty",
    description: "Commercial-grade 8-channel Network Video Recorder with plug-and-play PoE ports for smooth long-retention IP CCTV setups.",
    specs: ["8 Independent PoE Camera Ports", "HDMI & VGA 4K Simultaneous Output", "H.265+ Compression Saves Storage", "Supports 2 SATA Surveillance HDDs"],
    imageUrl: "/images/cpplus-nvr.jpg",
  },
];

const sampleProducts = [
  {
    title: "WD Purple 1TB Surveillance Hard Drive",
    category: "accessories",
    description: "24/7 engineered internal HDD optimized for HD & 4K CCTV DVR/NVR systems.",
    price: 4250,
    offerPercentage: 5,
    stock: 14,
    hideProduct: false,
    images: ["/images/cpplus-nvr.jpg"],
  },
  {
    title: "Crucial 500GB NVMe PCIe M.2 SSD",
    category: "computers",
    description: "High-speed SSD upgrade for faster laptop and desktop boot times.",
    price: 3499,
    offerPercentage: 10,
    stock: 16,
    hideProduct: false,
    images: ["https://placehold.co/640x420/f3f0e9/22385e?text=NVMe+SSD+500GB"],
  },
  {
    title: "65W GaN Fast USB-C Laptop & Mobile Charger",
    category: "mobiles",
    description: "Compact universal fast charger compatible with laptops, tablets, and smartphones.",
    price: 1899,
    offerPercentage: 12,
    stock: 25,
    hideProduct: false,
    images: ["https://placehold.co/640x420/f3f0e9/22385e?text=65W+GaN+Charger"],
  },
  {
    title: "Logitech Wireless Keyboard & Mouse Combo",
    category: "computers",
    description: "Reliable 2.4GHz full-size wireless desk setup with long battery life.",
    price: 1450,
    offerPercentage: 8,
    stock: 19,
    hideProduct: false,
    images: ["https://placehold.co/640x420/f3f0e9/22385e?text=Wireless+Combo"],
  },
];

async function run() {
  if (!process.env.MONGODB_URI) {
    throw new Error("MONGODB_URI is not set in .env");
  }
  await mongoose.connect(process.env.MONGODB_URI);
  console.log("Connected to MongoDB");

  for (const item of sampleCctvs) {
    await CCTV.updateOne({ title: item.title }, { $setOnInsert: item }, { upsert: true });
  }
  console.log(`Seeded ${sampleCctvs.length} CCTV items (CP Plus, Hikvision, Trueview).`);

  for (const prod of sampleProducts) {
    await Product.updateOne({ title: prod.title }, { $setOnInsert: prod }, { upsert: true });
  }
  console.log(`Seeded ${sampleProducts.length} shop products.`);

  await mongoose.disconnect();
  console.log("Seed complete.");
}

run().catch((err) => {
  console.error("Seed error:", err);
  process.exit(1);
});
