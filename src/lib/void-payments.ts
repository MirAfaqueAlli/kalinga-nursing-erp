import { sql } from "drizzle-orm";

/** This payment's receipt was cancelled or its cheque came back. For queries over `payment` under its own name. */
export const isVoided = () =>
  sql<number>`EXISTS (SELECT 1 FROM payment v WHERE v.reversed_payment_id = payment.payment_id AND v.gateway_status IN ('receipt_cancelled', 'cheque_returned'))`;
/** The row that takes such a payment off again. */
export const isVoiding = () => sql<number>`COALESCE(payment.gateway_status, '') IN ('receipt_cancelled', 'cheque_returned')`;
