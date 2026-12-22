import { Elements, PaymentElement, useElements, useStripe } from '@stripe/react-stripe-js';
import type { Appearance } from '@stripe/stripe-js';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { ArrowLeft, CircleCheck, Clock, FlaskConical, Lock, ShieldCheck, Store } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { InvoiceTotals } from '../../components/invoice/InvoiceParts';
import { DownloadInvoiceButton } from '../../components/job/InvoicePanel';
import { Plate } from '../../components/ui/Badge';
import { Button, ButtonLink } from '../../components/ui/Button';
import { Field, Input } from '../../components/ui/Field';
import { Spinner } from '../../components/ui/Spinner';
import { Alert, QueryView } from '../../components/ui/States';
import { usePublicShop } from '../../hooks/useShop';
import { api, errorMessage } from '../../lib/api';
import { money, vehicleName } from '../../lib/format';
import { getStripe, MIN_ONLINE_AMOUNT, TEST_CARDS, toMinorUnits } from '../../lib/payments';
import type { CheckoutResult, CheckoutSession, Invoice, PaymentConfig, VehicleLite } from '../../lib/types';

type InvoiceForPay = Invoice & { vehicleId: VehicleLite };
type Outcome = { kind: 'succeeded' | 'processing'; amount: number; reference: string; invoice: Invoice };

const appearance: Appearance = {
  theme: 'stripe',
  variables: {
    colorPrimary: '#18181b',
    colorText: '#18181b',
    colorTextSecondary: '#52525b',
    colorDanger: '#b91c1c',
    borderRadius: '6px',
    fontFamily: 'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
    spacingUnit: '4px',
  },
  rules: {
    '.Input': { borderColor: '#d4d4d8', boxShadow: 'none' },
    '.Input:focus': { borderColor: '#18181b', boxShadow: '0 0 0 3px rgba(245, 158, 11, 0.35)' },
    '.Label': { fontWeight: '600', fontSize: '13px' },
  },
};

function amountError(raw: string, balance: number, currency: string) {
  const n = Number(raw);
  if (!raw.trim() || !Number.isFinite(n) || n <= 0) return 'Enter an amount greater than zero';
  if (n > balance + 0.001) return `You can pay at most ${money(balance, currency)}`;
  if (n < MIN_ONLINE_AMOUNT && Math.abs(n - balance) > 0.001) return `The minimum online payment is ${money(MIN_ONLINE_AMOUNT, currency)}`;
  return '';
}

/** FR-9.2 — customer checkout: choose an amount, pay by card (Stripe) or, before Stripe is connected, in demo mode. */
export default function PayInvoice() {
  const { id = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const qc = useQueryClient();
  const shop = usePublicShop().data?.shop;
  const invoiceQ = useQuery({ queryKey: ['invoice', id], queryFn: () => api.get<{ invoice: InvoiceForPay }>(`/invoices/${id}`), enabled: Boolean(id) });
  const configQ = useQuery({ queryKey: ['payments', 'config'], queryFn: () => api.get<PaymentConfig>('/payments/config'), staleTime: 5 * 60_000 });
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const finish = (o: Outcome) => {
    setOutcome(o);
    // The payment response is the bare invoice; keep the populated customer, vehicle and job from the cache.
    const { amountPaid, balance, paymentStatus, paymentMethod, payments, paidAt } = o.invoice;
    qc.setQueryData(['invoice', id], (old: { invoice: InvoiceForPay } | undefined) => (old ? { invoice: { ...old.invoice, amountPaid, balance, paymentStatus, paymentMethod, payments, paidAt } } : old));
    void qc.invalidateQueries({ queryKey: ['invoice', id] });
    void qc.invalidateQueries({ queryKey: ['invoices'] });
    void qc.invalidateQueries({ queryKey: ['notifications'] });
    window.scrollTo({ top: 0 });
  };

  // Some payment methods leave the site (bank redirects); Stripe sends the customer back here with the intent id.
  const returnedIntent = params.get('payment_intent');
  const returned = useMutation({
    mutationFn: (paymentIntentId: string) => api.post<CheckoutResult>(`/invoices/${id}/checkout/confirm`, { paymentIntentId }),
    onSuccess: (r, paymentIntentId) => {
      setParams({}, { replace: true });
      if (r.status === 'succeeded' || r.status === 'processing') {
        const paid = r.invoice.payments.find((p) => p.reference === paymentIntentId);
        finish({ kind: r.status, amount: paid?.amount ?? 0, reference: paymentIntentId, invoice: r.invoice });
      }
    },
  });
  const started = useRef(false);
  useEffect(() => {
    if (returnedIntent && !started.current) {
      started.current = true;
      returned.mutate(returnedIntent);
    }
  }, [returnedIntent, returned]);

  return (
    <div className="mx-auto max-w-5xl">
      <Link to={`/app/invoices/${id}`} className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-zinc-600 hover:text-zinc-900">
        <ArrowLeft className="size-4" /> Back to invoice
      </Link>

      <QueryView query={invoiceQ}>
        {({ invoice }) => {
          if (outcome) return <Success outcome={outcome} invoice={invoice} />;
          if (returned.isPending) return <Waiting title="Confirming your payment…" message="Checking the result with the payment provider. This takes a few seconds." />;
          return (
            <>
              <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h1 className="text-xl font-bold tracking-tight text-zinc-900 sm:text-2xl">Pay invoice</h1>
                  <p className="mt-1 text-sm text-zinc-600">
                    <span className="font-mono">{invoice.invoiceNumber}</span> · {shop?.name ?? 'Workshop'}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-md border border-green-200 bg-green-50 px-2.5 py-1 text-[12px] font-semibold text-green-800">
                  <ShieldCheck className="size-3.5" /> Secure checkout
                </span>
              </div>
              {returned.isError && (
                <div className="mb-4">
                  <Alert title="We could not confirm that payment">{errorMessage(returned.error)}</Alert>
                </div>
              )}

              {invoice.balance <= 0 ? (
                <div className="rounded-lg border border-zinc-200 bg-white p-8 text-center">
                  <CircleCheck className="mx-auto size-10 text-green-600" />
                  <p className="mt-3 text-base font-semibold text-zinc-900">This invoice is already paid</p>
                  <ButtonLink to={`/app/invoices/${id}`} variant="secondary" className="mt-4">
                    View invoice
                  </ButtonLink>
                </div>
              ) : (
                <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
                  <QueryView query={configQ} loadingLabel="Preparing checkout…">
                    {(config) => <CheckoutCard invoice={invoice} config={config} onDone={finish} />}
                  </QueryView>
                  <OrderSummary invoice={invoice} />
                </div>
              )}
            </>
          );
        }}
      </QueryView>
    </div>
  );
}

function CheckoutCard({ invoice, config, onDone }: { invoice: Invoice; config: PaymentConfig; onDone: (o: Outcome) => void }) {
  const cur = invoice.currency;
  const [mode, setMode] = useState<'full' | 'custom'>('full');
  const [custom, setCustom] = useState('');
  const [touched, setTouched] = useState(false);
  const raw = mode === 'full' ? invoice.balance.toFixed(2) : custom;
  const error = amountError(raw, invoice.balance, cur);
  const amount = error ? null : Math.round(Number(raw) * 100) / 100;
  // Stripe Elements needs a positive amount at all times; keep the last valid one while the customer types.
  const [elementsAmount, setElementsAmount] = useState(invoice.balance);
  if (amount !== null && amount !== elementsAmount) setElementsAmount(amount);

  if (config.provider === 'disabled') {
    return (
      <Card>
        <Step n={1} title="Pay at the workshop" />
        <div className="flex items-start gap-3 rounded-md border border-zinc-200 bg-zinc-50 p-4">
          <Store className="mt-0.5 size-5 shrink-0 text-zinc-600" />
          <p className="text-sm text-zinc-700">Online card payment is not switched on yet. You can pay {money(invoice.balance, cur)} at the counter by cash, card or bank transfer when you collect your vehicle.</p>
        </div>
      </Card>
    );
  }

  const amountStep = (
    <>
      <Step n={1} title="How much would you like to pay?" />
      <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Payment amount">
        <AmountOption selected={mode === 'full'} onSelect={() => setMode('full')} title="Full balance" value={money(invoice.balance, cur)} />
        <AmountOption selected={mode === 'custom'} onSelect={() => setMode('custom')} title="Part payment" value="Choose amount" />
      </div>
      {mode === 'custom' && (
        <Field className="mt-3" label="Amount to pay" required error={touched ? error : undefined} hint={`Up to ${money(invoice.balance, cur)}. The rest stays on your balance.`}>
          {(p) => (
            <div className="relative">
              <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-zinc-500">{cur}</span>
              <Input {...p} autoFocus inputMode="decimal" className="tnum pl-12 font-mono" placeholder="0.00" value={custom} onChange={(e) => setCustom(e.target.value.replace(/[^\d.]/g, ''))} onBlur={() => setTouched(true)} />
            </div>
          )}
        </Field>
      )}
    </>
  );

  const payLabel = amount !== null ? `Pay ${money(amount, cur)}` : 'Pay';

  if (config.provider === 'demo') {
    return (
      <Card>
        {amountStep}
        <div className="mt-6">
          <Step n={2} title="Payment" />
          <DemoCheckout invoice={invoice} amount={amount} label={payLabel} onInvalid={() => setTouched(true)} onDone={onDone} />
        </div>
      </Card>
    );
  }

  return (
    <Card>
      {amountStep}
      <div className="mt-6">
        <Step n={2} title="Card details" />
        <Elements stripe={getStripe(config.publishableKey!)} options={{ mode: 'payment', amount: toMinorUnits(elementsAmount, cur), currency: cur.toLowerCase(), appearance }}>
          <StripeCheckout invoice={invoice} amount={amount} label={payLabel} testMode={config.testMode} onInvalid={() => setTouched(true)} onDone={onDone} />
        </Elements>
      </div>
    </Card>
  );
}

function StripeCheckout({ invoice, amount, label, testMode, onInvalid, onDone }: { invoice: Invoice; amount: number | null; label: string; testMode: boolean; onInvalid: () => void; onDone: (o: Outcome) => void }) {
  const stripe = useStripe();
  const elements = useElements();
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pay = async () => {
    if (amount === null) return onInvalid();
    if (!stripe || !elements) return;
    setBusy(true);
    setError(null);
    try {
      const { error: invalid } = await elements.submit();
      if (invalid) return setError(invalid.message ?? 'Check your card details.');
      const session = await api.post<CheckoutSession>(`/invoices/${invoice._id}/checkout`, { amount });
      const { error: failed, paymentIntent } = await stripe.confirmPayment({
        elements,
        clientSecret: session.clientSecret!,
        confirmParams: { return_url: `${window.location.origin}/app/invoices/${invoice._id}/pay` },
        redirect: 'if_required',
      });
      if (failed) return setError(failed.message ?? 'The payment did not go through.');
      const r = await api.post<CheckoutResult>(`/invoices/${invoice._id}/checkout/confirm`, { paymentIntentId: paymentIntent.id });
      if (r.status === 'succeeded' || r.status === 'processing') onDone({ kind: r.status, amount, reference: paymentIntent.id, invoice: r.invoice });
      else setError('The payment was not completed. You have not been charged.');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      {testMode && (
        <div className="mb-4 rounded-md border border-amber-300 bg-amber-50 px-3.5 py-3 text-[13px] text-amber-950">
          <p className="flex items-center gap-1.5 font-semibold">
            <FlaskConical className="size-4" /> Stripe test mode: no real money moves
          </p>
          <ul className="mt-1.5 space-y-0.5">
            {TEST_CARDS.map((c) => (
              <li key={c.number}>
                <span className="font-mono">{c.number}</span> · {c.label}
              </li>
            ))}
          </ul>
          <p className="mt-1">Any future expiry date, any CVC and any postcode.</p>
        </div>
      )}
      <div className={clsx('min-h-[180px]', !ready && 'grid place-items-center')}>
        {!ready && <Spinner className="size-5 text-zinc-400" />}
        <PaymentElement onReady={() => setReady(true)} options={{ layout: 'tabs' }} />
      </div>
      {error && (
        <div className="mt-4">
          <Alert>{error}</Alert>
        </div>
      )}
      <PayButton busy={busy} disabled={!ready || !stripe} onClick={pay}>
        {label}
      </PayButton>
      <TrustLine>Card details go straight to Stripe and never touch FixTrack&apos;s servers.</TrustLine>
    </div>
  );
}

function DemoCheckout({ invoice, amount, label, onInvalid, onDone }: { invoice: Invoice; amount: number | null; label: string; onInvalid: () => void; onDone: (o: Outcome) => void }) {
  const m = useMutation({
    mutationFn: (amt: number) => api.post<CheckoutResult>(`/invoices/${invoice._id}/checkout/demo`, { amount: amt }),
    onSuccess: (r, amt) => onDone({ kind: 'succeeded', amount: amt, reference: r.reference ?? '', invoice: r.invoice }),
  });
  return (
    <div>
      <div className="rounded-md border border-amber-300 bg-amber-50 px-3.5 py-3 text-[13px] text-amber-950">
        <p className="flex items-center gap-1.5 font-semibold">
          <FlaskConical className="size-4" /> Demo mode: Stripe is not connected yet
        </p>
        <p className="mt-1">
          The whole flow runs for real (invoice balance, receipts, notifications), but no card is asked for and nothing is charged. Add your Stripe test keys to the server to take real card details here.
        </p>
      </div>
      {m.isError && (
        <div className="mt-4">
          <Alert>{errorMessage(m.error)}</Alert>
        </div>
      )}
      <PayButton busy={m.isPending} onClick={() => (amount === null ? onInvalid() : m.mutate(amount))}>
        {label}
      </PayButton>
      <TrustLine>Payments are confirmed by the server before your balance changes.</TrustLine>
    </div>
  );
}

function OrderSummary({ invoice }: { invoice: InvoiceForPay }) {
  const shown = invoice.lineItems.slice(0, 4);
  const more = invoice.lineItems.length - shown.length;
  return (
    <aside className="h-fit rounded-lg border border-zinc-200 bg-white lg:sticky lg:top-24">
      <div className="border-b border-zinc-200 px-5 py-4">
        <p className="text-[12px] font-semibold tracking-wide text-zinc-500 uppercase">Order summary</p>
        <div className="mt-2 flex items-center gap-2">
          <Plate size="sm">{invoice.vehicleId.plateNumber}</Plate>
          <span className="truncate text-sm text-zinc-700">{vehicleName(invoice.vehicleId)}</span>
        </div>
      </div>
      <ul className="space-y-2 border-b border-zinc-200 px-5 py-4 text-[13px]">
        {shown.map((l, i) => (
          <li key={i} className="flex justify-between gap-3">
            <span className="min-w-0 truncate text-zinc-700">{l.description}</span>
            <span className="tnum shrink-0 font-mono text-zinc-900">{money(l.total, invoice.currency)}</span>
          </li>
        ))}
        {more > 0 && <li className="text-zinc-500">+ {more} more item{more === 1 ? '' : 's'}</li>}
      </ul>
      <div className="px-5 py-4">
        <InvoiceTotals invoice={invoice} compact />
      </div>
    </aside>
  );
}

function Success({ outcome, invoice }: { outcome: Outcome; invoice: Invoice }) {
  const cur = invoice.currency;
  const processing = outcome.kind === 'processing';
  return (
    <div className="mx-auto max-w-lg rounded-lg border border-zinc-200 bg-white p-6 text-center sm:p-8">
      <span className={clsx('mx-auto grid size-14 place-items-center rounded-full', processing ? 'bg-amber-100 text-amber-700' : 'bg-green-100 text-green-700')}>
        {processing ? <Clock className="size-7" /> : <CircleCheck className="size-7" />}
      </span>
      <h1 className="mt-4 text-xl font-bold tracking-tight text-zinc-900">{processing ? 'Payment processing' : 'Payment successful'}</h1>
      <p className="mt-1 text-sm text-zinc-600">
        {processing ? 'Your bank is still confirming this payment. Your balance updates automatically once it clears.' : `Thank you. A receipt has been sent to your notifications${invoice.balance > 0 ? '' : ' and the invoice is now settled'}.`}
      </p>
      <dl className="mt-6 space-y-2 rounded-md border border-zinc-200 bg-zinc-50 p-4 text-left text-sm">
        <Row label="Amount paid" value={<span className="font-semibold">{money(outcome.amount, cur)}</span>} />
        <Row label="Invoice" value={invoice.invoiceNumber} />
        {outcome.reference && <Row label="Reference" value={<span className="text-[12px] break-all">{outcome.reference}</span>} />}
        <Row label="Remaining balance" value={money(invoice.balance, cur)} />
      </dl>
      <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
        <ButtonLink to={`/app/invoices/${invoice._id}`}>View invoice</ButtonLink>
        <DownloadInvoiceButton invoice={invoice} size="md" label="Download receipt" />
        <ButtonLink to="/app" variant="ghost">
          Back to overview
        </ButtonLink>
      </div>
    </div>
  );
}

function Waiting({ title, message }: { title: string; message: string }) {
  return (
    <div className="mx-auto max-w-lg rounded-lg border border-zinc-200 bg-white p-8 text-center">
      <Spinner className="mx-auto size-7 text-zinc-500" />
      <p className="mt-4 text-base font-semibold text-zinc-900">{title}</p>
      <p className="mt-1 text-sm text-zinc-600">{message}</p>
    </div>
  );
}

const Card = ({ children }: { children: ReactNode }) => <section className="min-w-0 rounded-lg border border-zinc-200 bg-white p-5 sm:p-6">{children}</section>;

function Step({ n, title }: { n: number; title: string }) {
  return (
    <h2 className="mb-3 flex items-center gap-2.5 text-[15px] font-semibold text-zinc-900">
      <span className="grid size-6 place-items-center rounded-full bg-zinc-900 text-[12px] font-bold text-white">{n}</span>
      {title}
    </h2>
  );
}

function AmountOption({ selected, onSelect, title, value }: { selected: boolean; onSelect: () => void; title: string; value: string }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={clsx('flex items-center gap-3 rounded-md border px-4 py-3 text-left transition-colors', selected ? 'border-zinc-900 bg-zinc-50 ring-1 ring-zinc-900' : 'border-zinc-300 hover:border-zinc-400')}
    >
      <span className={clsx('grid size-4 shrink-0 place-items-center rounded-full border', selected ? 'border-zinc-900' : 'border-zinc-400')}>{selected && <span className="size-2 rounded-full bg-zinc-900" />}</span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-zinc-900">{title}</span>
        <span className="tnum block font-mono text-[13px] text-zinc-600">{value}</span>
      </span>
    </button>
  );
}

function PayButton({ busy, disabled, onClick, children }: { busy: boolean; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Button className="mt-5 h-12 w-full text-[15px]" loading={busy} disabled={disabled} icon={<Lock className="size-4" />} onClick={onClick}>
      {busy ? 'Processing…' : children}
    </Button>
  );
}

const TrustLine = ({ children }: { children: ReactNode }) => (
  <p className="mt-3 flex items-center justify-center gap-1.5 text-center text-[12px] text-zinc-500">
    <ShieldCheck className="size-3.5 shrink-0" /> {children}
  </p>
);

const Row = ({ label, value }: { label: string; value: ReactNode }) => (
  <div className="flex justify-between gap-3">
    <dt className="text-zinc-600">{label}</dt>
    <dd className="text-right font-mono text-zinc-900">{value}</dd>
  </div>
);
