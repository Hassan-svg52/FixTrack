import { ArrowRight, Check, Clock, FileCheck2, MapPin, Phone, Radio, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router';
import { buttonClass } from '../../components/ui/buttonStyles';
import { Plate } from '../../components/ui/Badge';
import { Spinner } from '../../components/ui/Spinner';
import { usePublicShop } from '../../hooks/useShop';
import { JOB_FLOW, STATUS_LABEL, WEEKDAYS } from '../../lib/constants';
import { money, num } from '../../lib/format';

const PREVIEW_STAGE = 4; // "In Repair" in the illustrative tracker

function TrackerPreview() {
  return (
    <div className="rounded-lg border border-zinc-300 bg-white shadow-[0_1px_0_#e4e4e7,0_20px_40px_-24px_rgb(24_24_27/0.35)]">
      <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3">
        <div className="min-w-0">
          <p className="font-mono text-[13px] font-semibold text-zinc-900">RO-000248</p>
          <p className="truncate text-[13px] text-zinc-500">2019 Toyota Corolla · Brake service</p>
        </div>
        <Plate size="sm">ABC-1234</Plate>
      </div>
      <ol className="px-4 py-3">
        {JOB_FLOW.map((s, i) => {
          const done = i < PREVIEW_STAGE;
          const current = i === PREVIEW_STAGE;
          return (
            <li key={s} className="relative flex gap-3 pb-3 last:pb-0">
              {i < JOB_FLOW.length - 1 && <span className={`absolute top-6 left-[11px] h-[calc(100%-18px)] w-px ${done ? 'bg-zinc-900' : 'bg-zinc-200'}`} aria-hidden />}
              <span
                className={`relative z-10 grid size-6 shrink-0 place-items-center rounded-full border text-[11px] font-bold ${
                  done ? 'border-zinc-900 bg-zinc-900 text-white' : current ? 'border-signal-500 bg-signal-50 text-signal-700' : 'border-zinc-300 bg-white text-zinc-400'
                }`}
              >
                {done ? <Check className="size-3.5" strokeWidth={3} /> : i + 1}
              </span>
              <span className="min-w-0 pt-0.5">
                <span className={`block text-sm ${current ? 'font-semibold text-zinc-900' : done ? 'text-zinc-700' : 'text-zinc-400'}`}>{STATUS_LABEL[s]}</span>
                {current && <span className="block text-[12px] text-signal-700">Technician working now · updated 2 min ago</span>}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="border-t border-zinc-200 px-4 py-2 text-[11px] font-medium tracking-wide text-zinc-400 uppercase">Example tracker</p>
    </div>
  );
}

export default function Landing() {
  const q = usePublicShop();
  const shop = q.data?.shop;

  return (
    <>
      <section className="border-b border-zinc-200 bg-zinc-50">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-[1.15fr_1fr] md:items-center md:py-20">
          <div className="min-w-0">
            <p className="inline-flex items-center gap-2 rounded border border-zinc-300 bg-white px-2.5 py-1 text-[12px] font-semibold tracking-wide text-zinc-700 uppercase">
              <span className="size-1.5 rounded-full bg-signal-500" aria-hidden />
              {shop?.name ?? 'Independent workshop'}
            </p>
            <h1 className="mt-5 text-[2rem] leading-[1.1] font-bold tracking-tight text-zinc-950 sm:text-5xl">
              Know exactly where your car is in the repair — <span className="underline decoration-signal-500 decoration-4 underline-offset-[6px]">without calling the garage.</span>
            </h1>
            <p className="mt-5 max-w-xl text-base text-zinc-600 sm:text-lg">
              {shop?.tagline ?? 'Book online, approve itemised estimates before any work starts, and follow every stage of the job live.'}
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link to="/register" className={buttonClass('primary', 'md', 'h-11 px-5')}>
                Book a service <ArrowRight className="size-4" />
              </Link>
              <Link to="/login" className={buttonClass('secondary', 'md', 'h-11 px-5')}>
                Track my vehicle
              </Link>
            </div>
            <dl className="mt-9 grid max-w-lg grid-cols-3 gap-4 border-t border-zinc-200 pt-6">
              {[
                ['8', 'tracked stages'],
                ['0', 'surprise charges'],
                ['24/7', 'online status'],
              ].map(([v, l]) => (
                <div key={l}>
                  <dt className="font-mono text-2xl font-semibold text-zinc-950">{v}</dt>
                  <dd className="text-[13px] text-zinc-500">{l}</dd>
                </div>
              ))}
            </dl>
          </div>
          <TrackerPreview />
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-2xl font-bold tracking-tight text-zinc-950">Services & starting prices</h2>
            <p className="mt-1 text-sm text-zinc-600">Final price is always confirmed in a written estimate you approve first.</p>
          </div>
        </div>
        {q.isPending ? (
          <div className="flex justify-center py-12 text-zinc-500">
            <Spinner />
          </div>
        ) : q.isError ? (
          <p className="mt-6 rounded-md border border-zinc-200 bg-zinc-50 p-4 text-sm text-zinc-600">Service list is temporarily unavailable. You can still sign in or register to book.</p>
        ) : (
          <div className="mt-6 grid overflow-hidden rounded-lg border border-zinc-200 sm:grid-cols-2">
            {q.data.categories.map((c, i) => (
              <div key={c._id} className={`flex min-w-0 gap-4 border-zinc-200 p-5 ${i > 0 ? 'border-t' : ''} ${i === 1 ? 'sm:border-t-0' : ''} ${i % 2 === 1 ? 'sm:border-l' : ''}`}>
                <span className="font-mono text-sm font-semibold text-zinc-400">{String(i + 1).padStart(2, '0')}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <h3 className="font-semibold text-zinc-950">{c.name}</h3>
                    <p className="font-mono text-sm text-zinc-900">from {money(c.basePrice, shop?.currency)}</p>
                  </div>
                  <p className="mt-1 text-sm text-zinc-600">{c.description}</p>
                  <p className="mt-2 inline-flex items-center gap-1 text-[12px] text-zinc-500">
                    <Clock className="size-3.5" aria-hidden /> approx. {num(c.estimatedHours, 1)} h
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="border-y border-zinc-800 bg-zinc-900 text-zinc-100">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-14 sm:px-6 md:grid-cols-3">
          {[
            { icon: Radio, title: 'Live status, every stage', body: 'From check-in to quality check, each change is pushed to your phone the moment the technician records it.' },
            { icon: FileCheck2, title: 'Approve before we start', body: 'Line-by-line labour and parts estimates. Nothing beyond inspection begins until you approve it online.' },
            { icon: ShieldCheck, title: 'Complete service history', body: 'Every visit, part and invoice stays on your vehicle’s record — useful at resale and at your next service.' },
          ].map((f) => (
            <div key={f.title}>
              <f.icon className="size-6 text-signal-400" aria-hidden />
              <h3 className="mt-3 font-semibold text-white">{f.title}</h3>
              <p className="mt-1.5 text-sm text-zinc-400">{f.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto grid max-w-6xl gap-8 px-4 py-14 sm:px-6 md:grid-cols-[1fr_1fr]">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-zinc-950">How it works</h2>
          <ol className="mt-6 space-y-5">
            {[
              ['Book', 'Pick your vehicle, a service and a time slot that has space.'],
              ['Drop off', 'We check the car in and open a digital job card with a vehicle inspection.'],
              ['Approve', 'Review the itemised estimate and approve or reject it in one tap.'],
              ['Collect', 'Get notified when it is ready. Download your invoice any time.'],
            ].map(([t, d], i) => (
              <li key={t} className="flex gap-4">
                <span className="grid size-8 shrink-0 place-items-center rounded-md border border-zinc-900 font-mono text-sm font-semibold">{i + 1}</span>
                <div>
                  <p className="font-semibold text-zinc-950">{t}</p>
                  <p className="text-sm text-zinc-600">{d}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
        <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-6">
          <h2 className="text-lg font-bold text-zinc-950">Visit the workshop</h2>
          {shop ? (
            <ul className="mt-4 space-y-3 text-sm text-zinc-700">
              {shop.address && (
                <li className="flex gap-3">
                  <MapPin className="mt-0.5 size-4 shrink-0 text-zinc-500" aria-hidden /> <span className="break-words">{shop.address}</span>
                </li>
              )}
              <li className="flex gap-3">
                <Clock className="mt-0.5 size-4 shrink-0 text-zinc-500" aria-hidden />
                <span>
                  {shop.openingHours}
                  <span className="block text-[13px] text-zinc-500">Booking slots: {shop.slots.join(' · ')} ({shop.workingDays.map((d) => WEEKDAYS[d]).join(', ')})</span>
                </span>
              </li>
              {shop.phone && (
                <li className="flex gap-3">
                  <Phone className="mt-0.5 size-4 shrink-0 text-zinc-500" aria-hidden />
                  <a href={`tel:${shop.phone.replace(/\s/g, '')}`} className="font-mono hover:underline">
                    {shop.phone}
                  </a>
                </li>
              )}
            </ul>
          ) : (
            <p className="mt-4 text-sm text-zinc-500">Contact details are loading…</p>
          )}
          <Link to="/register" className={buttonClass('primary', 'md', 'mt-6 w-full')}>
            Create an account to book
          </Link>
        </div>
      </section>
    </>
  );
}
