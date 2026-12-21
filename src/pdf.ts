import { formatDateDMY, formatTime12 } from "./lib/dateTime";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { CONTACT, LOGO_URL, QR_URL, REG_NO, REVIEW_LINK } from "./constants";
import type { CartItem, Patient, Totals } from "./types";

function getBase64(url: string): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "Anonymous";
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      canvas.getContext("2d")?.drawImage(img, 0, 0);
      resolve(canvas.toDataURL("image/png"));
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export async function generatePdf(opts: {
  patient: Patient;
  cart: CartItem[];
  invoiceNumber: string;
  totals: Totals;
}) {
  const { patient, cart, invoiceNumber, totals } = opts;
  const doc = new jsPDF();
  const pageWidth = doc.internal.pageSize.width;

  const charcoal: [number, number, number] = [30, 41, 59];
  const green: [number, number, number] = [22, 163, 74];
  const lightBg: [number, number, number] = [248, 250, 252];

  doc.setFillColor(...lightBg);
  doc.rect(0, 0, pageWidth, 55, "F");

  const logo = await getBase64(LOGO_URL);
  if (logo) doc.addImage(logo, "PNG", 15, 10, 35, 35);

  doc.setTextColor(...charcoal);
  doc.setFontSize(26);
  doc.setFont("helvetica", "bold");
  doc.text("XzeCure", pageWidth - 15, 22, { align: "right" });

  doc.setFontSize(9);
  doc.setTextColor(...green);
  doc.setFont("helvetica", "bold");
  doc.text("QUALITY HOME HEALTHCARE", pageWidth - 15, 28, { align: "right" });

  doc.setFontSize(8);
  doc.setTextColor(100);
  doc.setFont("helvetica", "normal");
  doc.text(`REG NO: ${REG_NO}`, pageWidth - 15, 33, { align: "right" });
  doc.text(`${CONTACT.website} | ${CONTACT.primaryPhone}`, pageWidth - 15, 38, { align: "right" });
  doc.text(CONTACT.email, pageWidth - 15, 43, { align: "right" });

  doc.setFillColor(...charcoal);
  doc.rect(15, 60, pageWidth - 30, 10, "F");
  doc.setTextColor(255);
  doc.setFontSize(9);
  doc.setFont("helvetica", "bold");
  doc.text(`INVOICE: ${invoiceNumber}`, 22, 66.5);
  doc.text(`DATE: ${formatDateDMY(patient.date)}`, pageWidth - 22, patient.time ? 64.8 : 66.5, { align: "right" });
  if (patient.time) doc.text(`TIME: ${formatTime12(patient.time)}`, pageWidth - 22, 68.6, { align: "right" });

  doc.setTextColor(100);
  doc.setFontSize(8);
  doc.text("SERVICE PROVIDER:", 15, 80);
  doc.text("PATIENT INFORMATION:", 110, 80);

  doc.setTextColor(...charcoal);
  doc.setFontSize(10);
  doc.setFont("helvetica", "bold");
  doc.text("XzeCure Medical Response Unit", 15, 85);
  doc.text(patient.name || "Valued Customer", 110, 85);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(`Dr. ${patient.doctorName || "Associate"}`, 15, 90);
  doc.text(`Phone: ${patient.phone || "N/A"}`, 110, 90);
  doc.text(`Details: ${patient.age || "-"}Y / ${patient.gender}`, 110, 95);
  const addr = doc.splitTextToSize(`Address: ${patient.address || "N/A"}`, 80);
  doc.text(addr, 110, 100);

  const tableRows = cart.map((it, i) => [i + 1, it.name, `₹ ${it.price}`, it.qty, `₹ ${it.price * it.qty}`]);
  autoTable(doc, {
    startY: 112,
    head: [["#", "Description of Services", "Price", "Qty", "Amount"]],
    body: tableRows,
    theme: "grid",
    headStyles: { fillColor: charcoal, fontSize: 9, halign: "center" },
    columnStyles: {
      0: { halign: "center", cellWidth: 10 },
      1: { halign: "left" },
      2: { halign: "center", cellWidth: 35 },
      3: { halign: "center", cellWidth: 15 },
      4: { halign: "center", cellWidth: 35 },
    },
  });

  const lastTable = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable;
  let currentY = (lastTable?.finalY ?? 130) + 10;
  const addSummary = (label: string, value: number | string, bold = false) => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(bold ? 12 : 9);
    doc.setTextColor(bold ? 0 : 100);
    doc.text(label, pageWidth - 60, currentY, { align: "right" });
    doc.text(`INR ${value}`, pageWidth - 15, currentY, { align: "right" });
    currentY += 7;
  };
  addSummary("Subtotal:", totals.subtotal.toLocaleString());
  if (totals.visitCharge > 0) addSummary("Visit Charges:", totals.visitCharge.toLocaleString());
  if (totals.discountAmount > 0) addSummary("Discount:", totals.discountAmount.toLocaleString());
  if (totals.surchargePercent > 0) addSummary(`Urgency Surge (${totals.surchargePercent}%):`, totals.surchargeAmount.toLocaleString());
  currentY += 2;
  addSummary("TOTAL PAYABLE:", totals.finalTotal.toLocaleString(), true);

  if (patient.comments) {
    currentY += 10;
    doc.setFontSize(9);
    doc.setTextColor(...charcoal);
    doc.setFont("helvetica", "bold");
    doc.text("COMMENTS / NOTES:", 15, currentY);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(80);
    const splitText = doc.splitTextToSize(patient.comments, 180);
    doc.text(splitText, 15, currentY + 5);
  }

  const sigY = 250;
  doc.setTextColor(...charcoal);
  doc.setFontSize(10);
  doc.setFont("helvetica", "bold");
  doc.text("__________________________", pageWidth - 15, sigY, { align: "right" });
  doc.text("Dr Arth Shah / Dr Kenil Shah", pageWidth - 15, sigY + 6, { align: "right" });
  doc.text("(XzeCure)", pageWidth - 15, sigY + 11, { align: "right" });

  const footerY = 270;
  doc.setFillColor(248, 250, 252);
  doc.rect(0, footerY, pageWidth, 27, "F");

  const qrImg = await getBase64(QR_URL);
  if (qrImg) doc.addImage(qrImg, "PNG", 165, footerY + 2, 23, 23);

  doc.setTextColor(...charcoal);
  doc.setFontSize(10);
  doc.setFont("helvetica", "bold");
  doc.text("Thank you for choosing XzeCure", 15, footerY + 8);

  doc.setFontSize(8);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(100);
  doc.text(`Registration: ${REG_NO}`, 15, footerY + 13);
  doc.setTextColor(...green);
  doc.text("RATE US ON GOOGLE: " + REVIEW_LINK, 15, footerY + 18);
  doc.setTextColor(150);
  doc.text(`${CONTACT.email} | ${CONTACT.primaryPhone}`, 15, footerY + 23);

  doc.save(`XzeCure_Receipt_${patient.name || "Patient"}.pdf`);
}
