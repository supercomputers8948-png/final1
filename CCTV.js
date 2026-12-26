const mongoose = require("mongoose");

const CctvSchema = new mongoose.Schema({
  title: {
    type: String,
    required: [true, "CCTV title is required"],
    trim: true,
  },
  brand: {
    type: String,
    default: "",
    trim: true,
  },
  modelCode: {
    type: String,
    default: "",
    trim: true,
  },
  cameraType: {
    type: String,
    required: true,
    enum: ["dome", "bullet", "ptz", "wifi", "nvr_dvr", "kit", "accessory"],
    default: "dome",
  },
  resolution: {
    type: String,
    default: "",
    trim: true,
  },
  nightVision: {
    type: String,
    default: "",
    trim: true,
  },
  connectivity: {
    type: String,
    default: "",
    trim: true,
  },
  price: {
    type: Number,
    required: [true, "Price is required"],
    min: 0,
  },
  offerPercentage: {
    type: Number,
    default: 0,
    min: 0,
    max: 90,
  },
  priority: {
    type: Number,
    required: true,
    default: 10,
    min: 1,
    max: 999,
  },
  featured: {
    type: Boolean,
    default: false,
  },
  stock: {
    type: Number,
    default: 0,
    min: 0,
  },
  isVisible: {
    type: Boolean,
    default: true,
  },
  warranty: {
    type: String,
    default: "2 Years Warranty",
    trim: true,
  },
  description: {
    type: String,
    default: "",
    trim: true,
  },
  specs: {
    type: [String],
    default: [],
  },
  // Accepts either an external https:// URL or a client-compressed data:image/... URI
  imageUrl: {
    type: String,
    default: "",
    trim: true,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
  updatedAt: {
    type: Date,
    default: Date.now,
  },
});

CctvSchema.index({ priority: 1, featured: -1, createdAt: -1 });

module.exports = mongoose.model("CCTV", CctvSchema);
