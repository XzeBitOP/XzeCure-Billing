export type ServiceItem = { name: string; price: number };
export type CartItem = ServiceItem & { qty: number; id: number };
export type DiscountType = "amount" | "percentage";

export type Patient = {
  name: string;
  phone: string;
  age: string;
  gender: string;
  address: string;
  doctorName: string;
  comments: string;
  date: string;
  /** HH:MM (24-hour), optional for older callers. */
  time?: string;
};

export type Totals = {
  subtotal: number;
  visitCharge: number;
  discountAmount: number;
  surchargePercent: number;
  surchargeAmount: number;
  finalTotal: number;
  manualTotal: string;
};
