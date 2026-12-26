const mongoose = require("mongoose");

const QuotationItemSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    hsn: { type: String, default: "", trim: true },
    qty: { type: Number, required: true, min: 0.01, default: 1 },
    unitPrice: { type: Number, required: true, min: 0, default: 0 },
    amount: { type: Number, required: true, min: 0, default: 0 },
  },
  { _id: false }
);

const DEFAULT_TERMS =
  "Terms & Conditions : Estimation Validity Period 7days Only, you should pay amount 75% before starting work, the 25% amount pays after material delivered, the work is complete we don't return back maintenance only. Without clear amount warranty may be invalid, 1 Year Manufacturing Warranty on described product Mentioned in retail invoice, the service center took 45 days to repair, Warranty does not cover in the case Pandemic Situation, Lockdown Condition, Act of God, Earthquake, Rat Cut, water drop, Physical Damage, Burning Condition etc. No warranty for CCTV Accessories, Mobile APP program. The customer has to Check Daily recording working or not. Service Not Including in Warranty Service complains Maintenance charges Within municipality 500, Within 50KM 1,500, Rupees Call:8688188948,8495098948 All Working Finishing Expertly.";

const QuotationSchema = new mongoose.Schema({
  id: { type: String, trim: true },
  invoiceNo: { type: String, default: "", trim: true },
  docType: { type: String, enum: ["Quotation", "Tax Invoice", "Sales Invoice"], default: "Quotation" },
  paymentMode: { type: String, default: "UPI", trim: true },
  date: { type: String, default: "", trim: true },
  customerName: { type: String, required: true, trim: true },
  customerPhone: { type: String, required: true, trim: true },
  customerAddress: { type: String, default: "", trim: true },
  customerGstin: { type: String, default: "", trim: true },
  notes: { type: String, default: "", trim: true },
  items: { type: [QuotationItemSchema], default: [] },
  totalQty: { type: Number, default: 0 },
  subTotal: { type: Number, default: 0 },
  taxRate: { type: Number, default: 0, min: 0, max: 28 },
  taxAmount: { type: Number, default: 0, min: 0 },
  totalAmount: { type: Number, default: 0 },
  received: { type: Number, default: 0 },
  balance: { type: Number, default: 0 },
  amountInWords: { type: String, default: "" },
  terms: { type: String, default: DEFAULT_TERMS },
  status: {
    type: String,
    enum: ["Requested", "Quoted", "Approved", "Invoiced", "Cancelled"],
    default: "Requested",
  },
  adminReply: { type: String, default: "", trim: true },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

QuotationSchema.index({ createdAt: -1 });

module.exports = mongoose.model("Quotation", QuotationSchema);
