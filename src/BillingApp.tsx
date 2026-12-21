import { useMemo, useState } from "react";
import { CONTACT, LOGO_URL, REG_NO, REVIEW_LINK, SERVICES_DATA, newInvoiceNumber } from "./constants";
import { generatePdf } from "./pdf";
import type { CartItem, DiscountType, Patient, ServiceItem } from "./types";
import DateTimeChoiceCard, { useDateTimeChoice } from "./components/DateTimeChoiceCard";
import PdfImportButton, { type ImportBanner } from "./components/PdfImportButton";
import { formatDateDMY, formatDateTimeDisplay, formatTime12, localDateISO } from "./lib/dateTime";
import { importedFieldLabels, type ParsedPatientPdf } from "./utils/pdfPatientImport";

// The signed-in username, and sign-out, are shown by the shared StaffTopBar.
export default function BillingApp() {
  const [patient, setPatient] = useState<Patient>({
    name: "",
    phone: "",
    age: "",
    gender: "Male",
    address: "",
    doctorName: "",
    comments: "",
    date: localDateISO(),
  });
  const [cart, setCart] = useState<CartItem[]>([]);
  const [visitCharge, setVisitCharge] = useState(0);
  const [surchargePercent, setSurchargePercent] = useState(0);
  const [manualTotal, setManualTotal] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [openCategory, setOpenCategory] = useState("Doctor Services");
  const [isGenerating, setIsGenerating] = useState(false);
  const [invoiceNumber, setInvoiceNumber] = useState(newInvoiceNumber);
  const [discountType, setDiscountType] = useState<DiscountType>("amount");
  const [discountValue, setDiscountValue] = useState(0);
  const [customName, setCustomName] = useState("");
  const [customPrice, setCustomPrice] = useState("");
  const dateTime = useDateTimeChoice();
  const [importBanner, setImportBanner] = useState<ImportBanner | null>(null);

  // The bill's date & time: live clock in "today" mode, or the manually chosen values.
  const billDate = dateTime.resolved.date;
  const billTime = dateTime.resolved.time;
  const billPatient: Patient = { ...patient, date: billDate, time: billTime };

  const applyPdfImport = (parsed: ParsedPatientPdf): string[] => {
    const next: Patient = { ...patient };
    if (parsed.name) next.name = parsed.name;
    if (parsed.phone) next.phone = parsed.phone;
    if (parsed.age) next.age = parsed.age;
    if (parsed.sex) next.gender = parsed.sex;
    if (parsed.address) next.address = parsed.address;
    setPatient(next);
    const filled = importedFieldLabels(parsed, "billing");
    if (parsed.billItems.length && cart.length === 0) {
      setCart(parsed.billItems.map((it, i) => ({ name: it.name, price: it.price, qty: it.qty, id: Date.now() + i })));
    } else if (parsed.billItems.length) {
      // Keep the items already added by hand.
      return filled.filter((f) => !f.includes("bill item"));
    }
    return filled;
  };

  const subtotal = cart.reduce((sum, item) => sum + item.price * item.qty, 0);
  const base = subtotal + Number(visitCharge);
  const discountAmount =
    discountType === "percentage" ? base * (Number(discountValue) / 100) : Number(discountValue) || 0;
  const afterDiscount = Math.max(0, base - discountAmount);
  const surchargeAmount = (afterDiscount * surchargePercent) / 100;
  const computedTotal = afterDiscount + surchargeAmount;
  const finalTotal = manualTotal !== "" ? Number(manualTotal) : computedTotal;

  const totals = {
    subtotal,
    visitCharge: Number(visitCharge) || 0,
    discountAmount,
    surchargePercent,
    surchargeAmount,
    finalTotal,
    manualTotal,
  };

  const filteredServices = useMemo(() => {
    if (!searchTerm) return SERVICES_DATA;
    return SERVICES_DATA.map((cat) => ({
      ...cat,
      items: cat.items.filter((item) => item.name.toLowerCase().includes(searchTerm.toLowerCase())),
    })).filter((cat) => cat.items.length > 0);
  }, [searchTerm]);

  const addToCart = (item: ServiceItem) => {
    const existing = cart.find((c) => c.name === item.name);
    if (existing) {
      setCart(cart.map((c) => (c === existing ? { ...c, qty: c.qty + 1 } : c)));
    } else {
      setCart([...cart, { ...item, qty: 1, id: Date.now() }]);
    }
  };

  const addCustomItem = () => {
    const name = customName.trim();
    const price = Number(customPrice);
    if (!name || !Number.isFinite(price) || price < 0) return;
    setCart([...cart, { name, price, qty: 1, id: Date.now() }]);
    setCustomName("");
    setCustomPrice("");
  };

  const handleExportPdf = async () => {
    setIsGenerating(true);
    try {
      await generatePdf({ patient: billPatient, cart, invoiceNumber, totals });
    } catch (err) {
      console.error(err);
      alert("Error exporting PDF. Please check connection.");
    } finally {
      setIsGenerating(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const openWA = () => {
    if (!patient.phone) return alert("Enter WhatsApp number.");
    const num = patient.phone.replace(/\D/g, "");
    const wa = num.length === 10 ? `91${num}` : num;
    const msg = `*XZECURE*\n\nHi *${patient.name}*,\nYour receipt ${invoiceNumber} for *INR ${finalTotal.toLocaleString()}* is ready.\n\nThank you for choosing XzeCure.\n*Rate us on Google:* ${REVIEW_LINK}\n\n_Follow us: @XzeCure_`;
    window.open(`https://wa.me/${wa}?text=${encodeURIComponent(msg)}`, "_blank");
  };

  return (
    <div className="min-h-screen">
      <nav className="no-print bg-white/80 backdrop-blur-md sticky top-0 z-50 border-b px-6 py-4 flex justify-between items-center shadow-sm gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="bg-slate-900 p-2 rounded-2xl shadow-lg">
            <img src={LOGO_URL} className="w-8 h-8" alt="X" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl font-black tracking-tight text-slate-900 leading-none">XzeCure</h1>
            <span className="text-[10px] font-bold text-green-600 uppercase tracking-widest block mt-1">
              Medical Billing
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap justify-end">
          <button
            onClick={handlePrint}
            disabled={cart.length === 0}
            className="bg-white border border-slate-200 hover:bg-slate-50 text-slate-900 px-4 py-2.5 rounded-xl font-bold transition-all active:scale-95 disabled:opacity-20 shadow-sm"
          >
            Print
          </button>
          <button
            onClick={handleExportPdf}
            disabled={cart.length === 0 || isGenerating}
            className="bg-slate-900 hover:bg-black text-white px-6 py-2.5 rounded-xl font-bold transition-all active:scale-95 disabled:opacity-20 flex items-center gap-2 shadow-xl shadow-slate-200"
          >
            Export PDF
          </button>
        </div>
      </nav>

      <div className="no-print max-w-6xl mx-auto px-4 lg:px-8 mt-4 space-y-3">
        <PdfImportButton
          onParsed={applyPdfImport}
          banner={importBanner}
          setBanner={setImportBanner}
          onUsePdfDate={(d, t) => dateTime.useManual(d, t)}
        />
        <DateTimeChoiceCard
          idPrefix="bill"
          choice={dateTime.choice}
          resolved={dateTime.resolved}
          onMode={dateTime.setMode}
          onChange={(patch) => dateTime.setChoice((prev) => ({ ...prev, ...patch }))}
        />
      </div>

      <main className="no-print max-w-6xl mx-auto p-4 lg:p-8 grid grid-cols-1 lg:grid-cols-12 gap-8 mt-4">
        <div className="lg:col-span-7 space-y-6">
          <section className="bg-white p-8 rounded-[2.5rem] border border-slate-200 shadow-sm">
            <h2 className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-6">
              Patient Records & Treatment
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <input
                type="text"
                placeholder="Patient Name"
                className="w-full p-4 bg-slate-50 border-none rounded-2xl outline-none"
                value={patient.name}
                onChange={(e) => setPatient({ ...patient, name: e.target.value })}
              />
              <input
                type="tel"
                placeholder="WhatsApp Number"
                className="w-full p-4 bg-slate-50 border-none rounded-2xl outline-none"
                value={patient.phone}
                onChange={(e) => setPatient({ ...patient, phone: e.target.value })}
              />
              <div className="flex gap-4">
                <input
                  type="number"
                  placeholder="Age"
                  className="w-1/3 p-4 bg-slate-50 border-none rounded-2xl outline-none"
                  value={patient.age}
                  onChange={(e) => setPatient({ ...patient, age: e.target.value })}
                />
                <select
                  className="flex-1 p-4 bg-slate-50 border-none rounded-2xl outline-none appearance-none"
                  value={patient.gender}
                  onChange={(e) => setPatient({ ...patient, gender: e.target.value })}
                >
                  <option>Male</option>
                  <option>Female</option>
                  <option>Other</option>
                </select>
              </div>
              <input
                type="text"
                placeholder="Attending Doctor"
                className="w-full p-4 bg-green-50 border border-green-100 rounded-2xl outline-none font-medium text-slate-700"
                value={patient.doctorName}
                onChange={(e) => setPatient({ ...patient, doctorName: e.target.value })}
              />
              <input
                type="text"
                placeholder="Invoice number"
                className="w-full p-4 bg-slate-50 border-none rounded-2xl outline-none font-mono"
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
              />
              <div
                className="w-full p-4 bg-slate-50 rounded-2xl text-sm font-semibold text-slate-700 flex items-center justify-between gap-2"
                data-testid="bill-form-datetime"
                title="Change this with the date & time choice at the top"
              >
                <span>{formatDateTimeDisplay(billDate, billTime)}</span>
                <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                  {dateTime.choice.mode === "today" ? "Today" : "Manual"}
                </span>
              </div>
              <input
                type="text"
                placeholder="Service Address / Location"
                className="md:col-span-2 p-4 bg-slate-50 border-none rounded-2xl outline-none"
                value={patient.address}
                onChange={(e) => setPatient({ ...patient, address: e.target.value })}
              />
              <div className="md:col-span-2 space-y-1">
                <label className="text-[10px] font-bold text-slate-400 uppercase ml-1">
                  Clinical Comments / Observations
                </label>
                <textarea
                  rows={2}
                  placeholder="e.g. Dressing of right knee, post-op care provided..."
                  className="w-full p-4 bg-slate-50 border-none rounded-2xl outline-none resize-none"
                  value={patient.comments}
                  onChange={(e) => setPatient({ ...patient, comments: e.target.value })}
                />
              </div>
            </div>
          </section>

          <div className="relative group">
            <input
              type="text"
              placeholder="Search treatments, kits, or nursing services..."
              className="w-full p-6 pl-14 rounded-[2.5rem] bg-white shadow-xl shadow-slate-200/50 border-none outline-none text-lg placeholder:text-slate-300"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            <span className="absolute left-6 top-1/2 -translate-y-1/2 text-slate-300 text-xl">🔍</span>
          </div>

          <div className="space-y-3">
            {filteredServices.map((cat, idx) => (
              <div key={idx} className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-sm">
                <button
                  onClick={() => setOpenCategory(openCategory === cat.category ? "" : cat.category)}
                  className="w-full px-8 py-5 flex justify-between items-center hover:bg-slate-50 transition-colors uppercase font-black text-[10px] tracking-widest text-slate-400"
                >
                  {cat.category}
                  <span
                    className="text-lg transition-transform"
                    style={{ transform: openCategory === cat.category ? "rotate(180deg)" : "none" }}
                  >
                    ▼
                  </span>
                </button>
                {openCategory === cat.category && (
                  <div className="p-2 grid grid-cols-1 md:grid-cols-2 gap-2 border-t border-slate-100">
                    {cat.items.map((item, i) => (
                      <div
                        key={i}
                        onClick={() => addToCart(item)}
                        className="p-5 rounded-3xl hover:bg-green-50 cursor-pointer flex justify-between items-center group transition-all service-card"
                      >
                        <div>
                          <h4 className="font-bold text-slate-800 text-sm group-hover:text-green-700 transition-colors">
                            {item.name}
                          </h4>
                          <p className="text-xs font-black text-green-600 mt-1">₹{item.price}</p>
                        </div>
                        <span className="text-slate-200 group-hover:text-green-600 text-2xl font-bold">+</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
            <div className="bg-white rounded-3xl border border-dashed border-slate-300 p-5 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
              <input
                type="text"
                placeholder="Custom item description"
                className="flex-1 p-3 bg-slate-50 border-none rounded-2xl outline-none text-sm"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
              />
              <input
                type="number"
                placeholder="Price"
                className="w-full sm:w-28 p-3 bg-slate-50 border-none rounded-2xl outline-none text-sm"
                value={customPrice}
                onChange={(e) => setCustomPrice(e.target.value)}
              />
              <button
                type="button"
                onClick={addCustomItem}
                className="px-5 py-3 rounded-2xl bg-green-600 text-white text-sm font-bold hover:bg-green-700"
              >
                Add item
              </button>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5">
          <div className="cart-gradient rounded-[3rem] p-10 text-white sticky top-28 shadow-2xl">
            <h3 className="text-2xl font-black mb-8 border-b border-white/10 pb-4 tracking-tighter flex justify-between italic">
              SUMMARY <span className="text-green-500 not-italic">{cart.length}</span>
            </h3>
            <div className="space-y-6 max-h-[300px] overflow-y-auto pr-3 custom-scroll mb-10">
              {cart.length === 0 ? (
                <p className="opacity-20 text-center py-10 uppercase tracking-widest text-xs">Selection Required</p>
              ) : (
                cart.map((item) => (
                  <div key={item.id} className="group flex justify-between items-start">
                    <div className="flex-1 pr-6">
                      <h4 className="text-sm font-black leading-tight tracking-tight">{item.name}</h4>
                      <div className="flex items-center gap-4 mt-3">
                        <div className="flex items-center bg-white/5 rounded-xl p-0.5 border border-white/10">
                          <button
                            onClick={() =>
                              setCart(cart.map((c) => (c.id === item.id ? { ...c, qty: Math.max(1, c.qty - 1) } : c)))
                            }
                            className="w-8 h-8 flex items-center justify-center hover:bg-green-600 transition-colors"
                          >
                            -
                          </button>
                          <span className="text-xs font-black w-8 text-center">{item.qty}</span>
                          <button
                            onClick={() => setCart(cart.map((c) => (c.id === item.id ? { ...c, qty: c.qty + 1 } : c)))}
                            className="w-8 h-8 flex items-center justify-center hover:bg-green-600 transition-colors"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-black text-green-400">₹{item.price * item.qty}</p>
                      <button
                        onClick={() => setCart(cart.filter((c) => c.id !== item.id))}
                        className="text-[10px] text-red-500 font-bold uppercase mt-3 tracking-tighter opacity-40 hover:opacity-100 transition-opacity"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="space-y-4 pt-6 border-t border-white/10">
              <div className="flex justify-between items-center text-xs font-bold opacity-40 uppercase tracking-widest">
                <span>Subtotal</span>
                <span>₹{subtotal.toLocaleString()}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-xs font-bold uppercase tracking-widest opacity-60">Visit Charges</span>
                <input
                  type="number"
                  className="w-24 bg-white/5 border-none rounded-xl px-4 py-2 text-right text-xs font-black outline-none focus:ring-2 focus:ring-green-600"
                  value={visitCharge}
                  onChange={(e) => setVisitCharge(Number(e.target.value))}
                />
              </div>
              <div className="flex justify-between items-center gap-3">
                <span className="text-xs font-bold uppercase tracking-widest opacity-60">Discount</span>
                <div className="flex items-center gap-1">
                  <select
                    value={discountType}
                    onChange={(e) => setDiscountType(e.target.value as DiscountType)}
                    className="bg-white/5 border-none rounded-xl px-2 py-2 text-[10px] font-black outline-none"
                  >
                    <option value="amount">₹</option>
                    <option value="percentage">%</option>
                  </select>
                  <input
                    type="number"
                    className="w-20 bg-white/5 border-none rounded-xl px-3 py-2 text-right text-xs font-black outline-none focus:ring-2 focus:ring-green-600"
                    value={discountValue}
                    onChange={(e) => setDiscountValue(Number(e.target.value))}
                  />
                </div>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-xs font-bold uppercase tracking-widest opacity-60">Urgency Surge</span>
                <div className="flex bg-white/5 rounded-xl p-1 gap-1 border border-white/10">
                  {[0, 10, 20].map((v) => (
                    <button
                      key={v}
                      onClick={() => setSurchargePercent(v)}
                      className={`px-4 py-2 rounded-lg text-[10px] font-black transition-all ${
                        surchargePercent === v ? "bg-green-600" : "opacity-40"
                      }`}
                    >
                      {v}%
                    </button>
                  ))}
                </div>
              </div>
              <div className="bg-white/5 p-8 rounded-[2.5rem] flex justify-between items-end mt-6 border border-white/5 shadow-inner">
                <div>
                  <p className="text-[10px] font-black text-green-500 uppercase tracking-widest mb-1 leading-none">
                    Net Total
                  </p>
                  <h2 className="text-4xl font-black text-white tracking-tighter">₹{finalTotal.toLocaleString()}</h2>
                </div>
                <div className="text-right">
                  <span className="text-[10px] opacity-20 font-black block mb-2 uppercase">Override</span>
                  <input
                    type="number"
                    placeholder="₹"
                    className="w-24 bg-white/10 border-none rounded-xl px-4 py-2 text-xs font-black outline-none"
                    value={manualTotal}
                    onChange={(e) => setManualTotal(e.target.value)}
                  />
                </div>
              </div>
              <button
                onClick={openWA}
                disabled={cart.length === 0}
                className="w-full bg-green-600 hover:bg-green-700 text-white py-6 rounded-[2.5rem] font-black text-xl shadow-2xl transition-all active:scale-95 disabled:opacity-30 mt-6 uppercase tracking-tight"
              >
                WhatsApp Receipt
              </button>
            </div>
          </div>
        </div>
      </main>

      <PrintableInvoice
        patient={billPatient}
        cart={cart}
        invoiceNumber={invoiceNumber}
        visitCharge={Number(visitCharge) || 0}
        discountAmount={discountAmount}
        surchargePercent={surchargePercent}
        surchargeAmount={surchargeAmount}
        finalTotal={finalTotal}
      />

      {isGenerating && (
        <div className="no-print fixed inset-0 bg-white/95 z-[1000] flex items-center justify-center">
          <div className="text-center animate-pulse">
            <div className="w-16 h-16 border-4 border-green-600 border-t-transparent rounded-full animate-spin mx-auto mb-6"></div>
            <h3 className="text-2xl font-black tracking-tighter uppercase text-slate-800">Finalizing Receipt</h3>
          </div>
        </div>
      )}
    </div>
  );
}

function PrintableInvoice({
  patient,
  cart,
  invoiceNumber,
  visitCharge,
  discountAmount,
  surchargePercent,
  surchargeAmount,
  finalTotal,
}: {
  patient: Patient;
  cart: CartItem[];
  invoiceNumber: string;
  visitCharge: number;
  discountAmount: number;
  surchargePercent: number;
  surchargeAmount: number;
  finalTotal: number;
}) {
  const subtotal = cart.reduce((sum, item) => sum + item.price * item.qty, 0);
  return (
    <div className="print-only text-black bg-white p-8 max-w-[800px] mx-auto">
      <div className="flex justify-between items-start border-b border-slate-200 pb-6 mb-6">
        <div>
          <img src={LOGO_URL} alt="XzeCure" className="h-16 w-16 object-contain mb-2" />
          <h1 className="text-2xl font-black">XzeCure</h1>
          <p className="text-sm text-green-700 font-bold uppercase tracking-widest">Quality Home Healthcare</p>
          <p className="text-xs text-slate-500 mt-1">REG NO: {REG_NO}</p>
          <p className="text-xs text-slate-500">
            {CONTACT.website} | {CONTACT.primaryPhone}
          </p>
          <p className="text-xs text-slate-500">{CONTACT.email}</p>
        </div>
        <div className="text-right">
          <p className="text-xs font-bold uppercase tracking-widest text-slate-400">Invoice</p>
          <p className="font-mono font-bold">{invoiceNumber}</p>
          <p className="text-sm mt-2" data-testid="bill-print-date">Date: {formatDateDMY(patient.date)}</p>
          {patient.time && <p className="text-sm" data-testid="bill-print-time">Time: {formatTime12(patient.time)}</p>}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-8 mb-6 text-sm">
        <div>
          <p className="text-xs font-bold uppercase text-slate-400 mb-1">Service provider</p>
          <p className="font-bold">XzeCure Medical Response Unit</p>
          <p>Dr. {patient.doctorName || "Associate"}</p>
        </div>
        <div>
          <p className="text-xs font-bold uppercase text-slate-400 mb-1">Billed to</p>
          <p className="font-bold">{patient.name || "Valued Customer"}</p>
          <p>Phone: {patient.phone || "N/A"}</p>
          <p>
            {patient.age || "-"}Y / {patient.gender}
          </p>
          <p>{patient.address || "N/A"}</p>
        </div>
      </div>
      <table className="w-full text-sm border-collapse mb-6">
        <thead>
          <tr className="bg-slate-800 text-white">
            <th className="p-2 text-left">#</th>
            <th className="p-2 text-left">Description</th>
            <th className="p-2 text-right">Price</th>
            <th className="p-2 text-center">Qty</th>
            <th className="p-2 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {cart.map((item, i) => (
            <tr key={item.id} className="border-b border-slate-200">
              <td className="p-2">{i + 1}</td>
              <td className="p-2">{item.name}</td>
              <td className="p-2 text-right">₹{item.price}</td>
              <td className="p-2 text-center">{item.qty}</td>
              <td className="p-2 text-right">₹{item.price * item.qty}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex justify-end text-sm">
        <div className="w-64 space-y-1">
          <div className="flex justify-between">
            <span>Subtotal</span>
            <span>₹{subtotal.toLocaleString()}</span>
          </div>
          {visitCharge > 0 && (
            <div className="flex justify-between">
              <span>Visit charges</span>
              <span>₹{visitCharge.toLocaleString()}</span>
            </div>
          )}
          {discountAmount > 0 && (
            <div className="flex justify-between">
              <span>Discount</span>
              <span>₹{discountAmount.toLocaleString()}</span>
            </div>
          )}
          {surchargePercent > 0 && (
            <div className="flex justify-between">
              <span>Urgency surge ({surchargePercent}%)</span>
              <span>₹{surchargeAmount.toLocaleString()}</span>
            </div>
          )}
          <div className="flex justify-between font-black text-base border-t border-slate-300 pt-2">
            <span>Total payable</span>
            <span>₹{finalTotal.toLocaleString()}</span>
          </div>
        </div>
      </div>
      {patient.comments && (
        <div className="mt-6 text-sm">
          <p className="font-bold uppercase text-xs text-slate-400">Comments / notes</p>
          <p>{patient.comments}</p>
        </div>
      )}
      <div className="mt-16 flex justify-between items-end text-sm">
        <div className="text-xs text-slate-500">
          <p>Thank you for choosing XzeCure</p>
          <p>Registration: {REG_NO}</p>
          <p>
            {CONTACT.email} | {CONTACT.primaryPhone} | {CONTACT.secondaryPhone}
          </p>
        </div>
        <div className="text-right">
          <p className="border-t border-slate-400 pt-2 font-bold">Dr Arth Shah / Dr Kenil Shah</p>
          <p className="text-xs">(XzeCure)</p>
        </div>
      </div>
    </div>
  );
}
