/**
 * Human-facing documentation for each route, keyed by "METHOD /path" exactly as
 * the route is mounted (Express syntax, without the /api prefix).
 *
 * Everything else in the OpenAPI document (parameters, request bodies, roles,
 * error responses) is derived from the routers and their Zod schemas, so it
 * cannot drift from the code. A unit test fails if a route is added without an
 * entry here, or an entry is left behind after a route is removed.
 */
export interface RouteDoc {
  summary: string;
  description?: string;
  /** Success status when it is not 200. */
  status?: 201;
  /** The route can fail with 409 Conflict (duplicates, illegal state changes, capacity). */
  conflict?: boolean;
  /** Success body is a file rather than JSON. */
  pdf?: boolean;
  /** Request body example shown in Swagger UI. */
  example?: Record<string, unknown>;
}

export const ROUTE_DOCS: Record<string, RouteDoc> = {
  // Public
  'GET /public/shop': { summary: 'Garage profile and active services for the landing page', description: 'No personal data (NFR-5.7).' },

  // Auth (FR-1)
  'POST /auth/register': {
    summary: 'Register a customer account',
    status: 201,
    conflict: true,
    example: { name: 'Ayesha Khan', email: 'ayesha@example.com', phone: '+92 300 1234567', password: 'Garage2026' },
  },
  'POST /auth/login': { summary: 'Sign in and receive a JWT', example: { email: 'admin@fixtrack.dev', password: 'FixTrack@2026' } },
  'POST /auth/forgot-password': { summary: 'Email a single-use password reset link', description: 'Always answers the same way, whether or not the email exists.', example: { email: 'customer@fixtrack.dev' } },
  'POST /auth/reset-password': { summary: 'Set a new password with a reset token', description: 'Revokes every existing session for the account.' },
  'GET /auth/me': { summary: 'Current user profile' },
  'PATCH /auth/me': { summary: 'Update own name, phone or address', example: { phone: '+92 321 7654321' } },
  'POST /auth/change-password': { summary: 'Change password', description: 'Returns a fresh session; other devices are signed out.' },
  'POST /auth/logout': { summary: 'Sign out and revoke this token server-side (FR-1.6)' },

  // Shop
  'GET /shop/settings': { summary: 'Garage settings: hours, slots, capacity, tax, currency' },
  'PATCH /shop/settings': { summary: 'Update garage settings' },
  'GET /service-categories/': { summary: 'List service categories' },
  'POST /service-categories/': { summary: 'Create a service category', status: 201, conflict: true },
  'PATCH /service-categories/:id': { summary: 'Update or deactivate a service category' },

  // Users (FR-1.4, FR-2.5, FR-7.3)
  'GET /users/mechanics': { summary: 'Mechanics with their open-job workload (FR-7.3)' },
  'POST /users/mechanics': { summary: 'Create a mechanic account (FR-1.4)', status: 201, conflict: true },
  'PATCH /users/mechanics/:id': { summary: 'Update or deactivate a mechanic', description: 'Deactivation revokes the mechanic’s sessions immediately.' },
  'GET /users/customers': { summary: 'Search the customer directory (FR-2.5)' },
  'POST /users/customers': { summary: 'Create a walk-in customer', status: 201, conflict: true },
  'GET /users/customers/:id': { summary: 'Customer record with vehicles and job history' },
  'GET /search/': { summary: 'Global search across customers, plates and RO numbers' },

  // Vehicles (FR-2)
  'GET /vehicles/lookup/:plate': { summary: 'Find a vehicle by number plate, with full service history (FR-2.2)' },
  'GET /vehicles/': { summary: 'List vehicles (customers see only their own)' },
  'POST /vehicles/': { summary: 'Register a vehicle (FR-2.1)', status: 201, conflict: true, example: { plateNumber: 'LEA-1234', make: 'Toyota', model: 'Corolla', year: 2019, mileage: 64000 } },
  'GET /vehicles/:id': { summary: 'Vehicle details' },
  'PATCH /vehicles/:id': { summary: 'Update a vehicle (FR-2.4)', description: 'Customers cannot roll the odometer back.' },
  'DELETE /vehicles/:id': { summary: 'Archive a vehicle', conflict: true },
  'GET /vehicles/:id/history': { summary: 'Service history timeline (FR-2.3)' },

  // Appointments (FR-3)
  'GET /appointments/availability': { summary: 'Remaining capacity for each slot on a date' },
  'GET /appointments/': { summary: 'List appointments (customers see only their own)' },
  'POST /appointments/': { summary: 'Book an appointment (FR-3.1)', status: 201, conflict: true, description: 'Capacity is enforced atomically; a full slot returns 409 SLOT_FULL (FR-3.2).' },
  'GET /appointments/:id': { summary: 'Appointment details' },
  'PATCH /appointments/:id/confirm': { summary: 'Confirm a pending appointment (FR-3.3)', conflict: true },
  'PATCH /appointments/:id/reschedule': { summary: 'Move an appointment to another slot', conflict: true },
  'PATCH /appointments/:id/reject': { summary: 'Decline an appointment with a reason', conflict: true },
  'PATCH /appointments/:id/cancel': { summary: 'Customer cancels their own appointment', conflict: true },
  'POST /appointments/:id/convert': { summary: 'Check in: convert a confirmed appointment into a job card (FR-3.4)', status: 201, conflict: true },

  // Jobs (FR-4, FR-5, FR-7)
  'GET /jobs/': { summary: 'List job cards, scoped by role (FR-7.2, NFR-2.5)' },
  'POST /jobs/': { summary: 'Open a job card with an RO number and DVI checklist (FR-4.1)', status: 201, conflict: true },
  'GET /jobs/:id': { summary: 'Job detail: status history, DVI, notes, photos and allowed transitions (FR-5.3)' },
  'PATCH /jobs/:id': { summary: 'Edit job details (issues, priority, promised time, deposit)' },
  'POST /jobs/:id/transition': {
    summary: 'Move the job to its next status (FR-4.2/4.4)',
    conflict: true,
    description: 'Stages cannot be skipped. Estimate Sent and Approved are reached only through the estimate flow. Each change is logged and pushed to the customer over Socket.io.',
    example: { to: 'diagnosed', note: 'Inspection complete' },
  },
  'PUT /jobs/:id/mechanics': { summary: 'Assign mechanics (FR-7.1)' },
  'PUT /jobs/:id/dvi': { summary: 'Save digital vehicle inspection results (FR-4.5)' },
  'POST /jobs/:id/notes': { summary: 'Add an internal or customer-visible note (FR-4.6)', status: 201 },
  'POST /jobs/:id/photos': { summary: 'Upload up to 6 photos (JPEG, PNG or WebP) (FR-4.6)', status: 201, description: 'File signatures are checked, not just the declared MIME type.' },
  'DELETE /jobs/:id/photos/:photoId': { summary: 'Remove a photo' },
  'GET /jobs/:id/estimates': { summary: 'Estimates for a job' },
  'POST /jobs/:id/estimates': { summary: 'Create a draft estimate or add-on estimate (FR-6.1/6.5)', status: 201, conflict: true },

  // Estimates (FR-6, FR-8.2)
  'PUT /estimates/:id': { summary: 'Edit a draft or rejected estimate', conflict: true },
  'DELETE /estimates/:id': { summary: 'Delete a draft estimate', conflict: true },
  'POST /estimates/:id/send': { summary: 'Send the estimate to the customer (FR-6.2)', conflict: true },
  'POST /estimates/:id/decision': { summary: 'Approve or reject an estimate (FR-6.3)', conflict: true, example: { decision: 'approve', note: '' } },
  'POST /estimates/:id/lines/:lineId/use': { summary: 'Confirm a part was used; deducts stock in a transaction (FR-8.2/8.4)', conflict: true },

  // Inventory (FR-8)
  'GET /inventory/': { summary: 'List parts (cost price hidden from mechanics)' },
  'GET /inventory/low-stock': { summary: 'Parts at or below their reorder threshold (FR-8.3)' },
  'GET /inventory/reports/top-used': { summary: 'Most-used parts over a date range (FR-8.5)' },
  'POST /inventory/': { summary: 'Add a part (FR-8.1)', status: 201, conflict: true },
  'GET /inventory/:id': { summary: 'Part detail with stock ledger and reorder requests' },
  'PATCH /inventory/:id': { summary: 'Update part details', conflict: true },
  'POST /inventory/:id/stock': { summary: 'Restock or adjust stock (ledgered)', conflict: true },
  'POST /inventory/:id/reorder-requests': { summary: 'Request a reorder (FR-8.4)', status: 201 },

  // Invoices (FR-9)
  'GET /invoices/': { summary: 'List invoices (customers see only their own)' },
  'GET /invoices/:id': { summary: 'Invoice detail with payments' },
  'GET /invoices/:id/pdf': { summary: 'Download the invoice as PDF (FR-9.1)', pdf: true },
  'POST /invoices/:id/payments': { summary: 'Record a payment (FR-9.2)', conflict: true, example: { amount: 100, method: 'cash', reference: '' } },
  'POST /invoices/:id/checkout': {
    summary: 'Start an online payment for own invoice',
    description: 'Omit amount to pay the full balance. In Stripe mode returns a PaymentIntent client secret for the Payment Element; in demo mode returns the validated amount only.',
    conflict: true,
    example: { amount: 48.06 },
  },
  'POST /invoices/:id/checkout/confirm': {
    summary: 'Confirm a finished Stripe payment',
    description: 'The server retrieves the PaymentIntent from Stripe and applies it to the invoice once, whatever the browser reports.',
    example: { paymentIntentId: 'pi_3PExample' },
  },
  'POST /invoices/:id/checkout/demo': { summary: 'Complete a simulated card payment (demo mode only)', description: 'Refused once Stripe is configured or in production.', conflict: true, example: { amount: 48.06 } },

  // Payments
  'GET /payments/config': { summary: 'Online payment mode for the checkout: stripe, demo or disabled' },

  // Notifications (FR-10)
  'GET /notifications/': { summary: 'In-app notifications with unread count' },
  'POST /notifications/read': { summary: 'Mark notifications read', example: { all: true } },

  // Analytics (FR-12, FR-7.4, FR-11.2)
  'GET /analytics/dashboard': { summary: 'Admin dashboard in one call (cached in Redis)' },
  'GET /analytics/revenue': { summary: 'Revenue by day, week or month (FR-12.1)' },
  'GET /analytics/status': { summary: 'Live count of jobs in each status (FR-12.2)' },
  'GET /analytics/services': { summary: 'Top services by volume and revenue (FR-12.3)' },
  'GET /analytics/turnaround': { summary: 'Average turnaround time (FR-12.4)' },
  'GET /analytics/mechanics': { summary: 'Jobs completed per mechanic per period (FR-7.4)' },
  'GET /analytics/feedback': { summary: 'Average rating, distribution and recent comments (FR-11.2)' },

  // Feedback (FR-11)
  'GET /feedback/': { summary: 'List feedback (customers see their own)' },
  'POST /feedback/': { summary: 'Rate a closed job, once (FR-11.1)', status: 201, conflict: true, example: { jobCardId: '000000000000000000000000', rating: 5, comment: 'Quick and clear.' } },
};
