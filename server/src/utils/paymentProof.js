// Reads a payment screenshot / photo (GPay, PhonePe, Paytm, BHIM, bank app, NEFT /
// IMPS receipt, card slip) with Gemini and returns the transaction details for the
// HR registration form. The HR always checks and can edit what is filled in.
import { geminiJson } from './callAnalysis.js';

const PROMPT = `You are reading ONE image: a screenshot or photo of a payment made in India to an education academy
(UPI apps like Google Pay, PhonePe, Paytm, BHIM, Amazon Pay; a bank app; a NEFT / IMPS / RTGS receipt; a card slip; a cash receipt).
Read only what is printed in the image. Never guess or invent a value — use "" (or 0 for amount) when it is not visible.
- transactionId: the main reference the bank uses to trace the payment. Prefer the UPI Reference No / UTR / RRN (usually 12 digits for UPI),
  then "UPI transaction ID", "Transaction ID", "Ref No". Copy it exactly, without spaces.
- otherIds: every other ID / reference number shown, each with the label printed next to it (e.g. "Google transaction ID", "Order ID").
- payerName: the person who PAID (From / Paid by / Debited from / sender). Not the academy.
- payerBank: the payer's bank (e.g. "State Bank of India", "HDFC Bank") if shown, else "".
- payerAccount: the payer's masked account / UPI ID if shown (e.g. "XXXX1234", "name@okhdfcbank"), else "".
- payeeName: who RECEIVED the money (To / Paid to), if shown.
- app: the app or channel (e.g. "Google Pay", "PhonePe", "Paytm", "BHIM", "Net Banking", "Card", "Cash").
- paymentMode: one of UPI, NET_BANKING, CARD, CASH, OTHER.
- amount: the amount paid in rupees as a number (no commas, no ₹).
- dateTime: the date and time exactly as printed.
- status: SUCCESS, PENDING, FAILED or UNKNOWN as shown on the screen.
- isPaymentProof: false if the image is not a payment screenshot / receipt at all.
- note: one short sentence for the HR if something looks wrong (blurry, cut off, failed, two payments in one image), else "".`;

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    isPaymentProof: { type: 'BOOLEAN' },
    transactionId: { type: 'STRING' },
    otherIds: { type: 'ARRAY', items: { type: 'OBJECT', properties: { label: { type: 'STRING' }, value: { type: 'STRING' } }, required: ['label', 'value'] } },
    payerName: { type: 'STRING' },
    payerBank: { type: 'STRING' },
    payerAccount: { type: 'STRING' },
    payeeName: { type: 'STRING' },
    app: { type: 'STRING' },
    paymentMode: { type: 'STRING', enum: ['UPI', 'NET_BANKING', 'CARD', 'CASH', 'OTHER'] },
    amount: { type: 'NUMBER' },
    dateTime: { type: 'STRING' },
    status: { type: 'STRING', enum: ['SUCCESS', 'PENDING', 'FAILED', 'UNKNOWN'] },
    note: { type: 'STRING' }
  },
  required: ['isPaymentProof', 'transactionId', 'payerName', 'payerBank', 'app', 'paymentMode', 'amount', 'status']
};

const str = (v, n = 120) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

export async function readPaymentProof(buffer, mimeType) {
  const raw = await geminiJson({
    tag: 'pay-proof',
    maxOutputTokens: 1500,
    schema: SCHEMA,
    parts: [{ text: PROMPT }, { inline_data: { mime_type: mimeType, data: buffer.toString('base64') } }]
  });
  const amount = Number(String(raw?.amount ?? '').replace(/[^0-9.]/g, ''));
  return {
    isPaymentProof: raw?.isPaymentProof !== false,
    transactionId: str(raw?.transactionId, 60).replace(/\s+/g, ''),
    otherIds: (Array.isArray(raw?.otherIds) ? raw.otherIds : []).slice(0, 6)
      .map((x) => ({ label: str(x?.label, 60), value: str(x?.value, 60).replace(/\s+/g, '') })).filter((x) => x.value),
    payerName: str(raw?.payerName, 80),
    payerBank: str(raw?.payerBank, 80),
    payerAccount: str(raw?.payerAccount, 80),
    payeeName: str(raw?.payeeName, 80),
    app: str(raw?.app, 40),
    paymentMode: ['UPI', 'NET_BANKING', 'CARD', 'CASH', 'OTHER'].includes(raw?.paymentMode) ? raw.paymentMode : 'OTHER',
    amount: Number.isFinite(amount) ? amount : 0,
    dateTime: str(raw?.dateTime, 60),
    status: ['SUCCESS', 'PENDING', 'FAILED', 'UNKNOWN'].includes(raw?.status) ? raw.status : 'UNKNOWN',
    note: str(raw?.note, 200)
  };
}
