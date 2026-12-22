import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EstimateEditor } from '../../src/components/job/EstimateEditor';
import { setCurrency } from '../../src/lib/format';
import type { Estimate, Part } from '../../src/lib/types';
import { jsonResponse, renderWithProviders, stubFetch } from '../test-utils';

const rs = (n: number) => new Intl.NumberFormat('en-PK', { style: 'currency', currency: 'PKR', maximumFractionDigits: 0 }).format(n).replace(/\s/g, ' '); // the DOM matchers normalise the no-break space

const part = (over: Partial<Part>): Part => ({
  _id: 'p1',
  name: 'Brake pads (front)',
  sku: 'BRK-PAD-FR',
  category: 'Brakes',
  brand: 'Bosch',
  unitPrice: 8500,
  stockQty: 12,
  reorderThreshold: 4,
  location: 'A1',
  active: true,
  ...over,
});
const inventory = { items: [part({}), part({ _id: 'p2', name: 'Engine oil 4L', sku: 'OIL-5W30', category: 'Fluids', unitPrice: 9500, stockQty: 2, reorderThreshold: 3 })], total: 2, page: 1, limit: 100 };

const renderEditor = (props: Partial<Parameters<typeof EstimateEditor>[0]> = {}) => {
  const onClose = vi.fn();
  renderWithProviders(<EstimateEditor open onClose={onClose} jobId="job-1" kind="primary" {...props} />);
  return { onClose };
};

describe('EstimateEditor (FR-6.1 / FR-6.5 in the UI)', () => {
  beforeEach(() => setCurrency('PKR'));
  afterEach(() => {
    vi.unstubAllGlobals();
    setCurrency('USD');
  });

  it('starts a new estimate with one labour line at the PKR default rate and one empty part line', async () => {
    stubFetch(jsonResponse(200, inventory));
    renderEditor();
    expect(screen.getByRole('dialog', { name: 'New estimate' })).toBeInTheDocument();
    expect(screen.getByText(/Saved as a draft/)).toBeInTheDocument();
    expect(screen.getAllByLabelText('Type')).toHaveLength(2);
    expect(screen.getByLabelText('Rate / h')).toHaveValue('2500');
    // 1 hour × Rs 2,500 labour, no part chosen yet
    expect(screen.getByText('Subtotal (tax added on save)').nextElementSibling).toHaveTextContent(rs(2500));
    expect(await screen.findByRole('option', { name: /Brake pads \(front\) · BRK-PAD-FR/ })).toBeInTheDocument();
  });

  it('blocks saving and explains each missing field', async () => {
    const fetch = stubFetch(jsonResponse(200, inventory));
    renderEditor();
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(screen.getByText('Describe the labour')).toBeInTheDocument();
    expect(screen.getByText('Choose a part')).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(1); // only the inventory load, nothing posted
  });

  it('rejects zero hours, fractional part units and an empty rate', async () => {
    stubFetch(jsonResponse(200, inventory));
    renderEditor();
    const [hours, qty] = screen.getAllByLabelText(/^(Hours|Qty)$/);
    await userEvent.clear(hours!);
    await userEvent.type(hours!, '0');
    await userEvent.clear(screen.getByLabelText('Rate / h'));
    await userEvent.clear(qty!);
    await userEvent.type(qty!, '1.5');
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(screen.getByText('Qty > 0')).toBeInTheDocument();
    expect(screen.getByText('Enter a rate')).toBeInTheDocument();
    expect(screen.getByText('Whole units')).toBeInTheDocument();
  });

  it('prices a chosen part from inventory, flags low stock and totals the lines', async () => {
    stubFetch(jsonResponse(200, inventory));
    renderEditor();
    await screen.findByRole('option', { name: /Engine oil 4L/ });
    await userEvent.type(screen.getByLabelText('Description'), 'Oil change');
    await userEvent.selectOptions(screen.getByLabelText('Part'), 'p2');
    expect(screen.getByText('2 in stock · low')).toBeInTheDocument();
    const qty = screen.getByLabelText('Qty');
    await userEvent.clear(qty);
    await userEvent.type(qty, '2');
    // Rs 2,500 labour + 2 × Rs 9,500 oil
    expect(screen.getByText('Subtotal (tax added on save)').nextElementSibling).toHaveTextContent(rs(21500));
  });

  it('adds and removes lines', async () => {
    stubFetch(jsonResponse(200, inventory));
    renderEditor();
    await userEvent.click(screen.getByRole('button', { name: 'Labour' }));
    await userEvent.click(screen.getByRole('button', { name: 'Part' }));
    expect(screen.getAllByLabelText('Type')).toHaveLength(4);
    await userEvent.click(screen.getByRole('button', { name: 'Remove line 1' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove line 1' }));
    expect(screen.getAllByLabelText('Type')).toHaveLength(2);
  });

  it('switching a line from labour to part resets its fields', async () => {
    stubFetch(jsonResponse(200, inventory));
    renderEditor();
    const [firstType] = screen.getAllByLabelText('Type');
    await userEvent.selectOptions(firstType!, 'part');
    expect(screen.queryByLabelText('Description')).not.toBeInTheDocument();
    expect(screen.getAllByLabelText('Part')).toHaveLength(2);
  });

  it('asks for at least one line when every line is removed', async () => {
    stubFetch(jsonResponse(200, inventory));
    renderEditor();
    await userEvent.click(screen.getByRole('button', { name: 'Remove line 2' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove line 1' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(screen.getByText('Add at least one line item')).toBeInTheDocument();
  });

  it('posts a new estimate with the line items and notes, then closes', async () => {
    const fetch = stubFetch(jsonResponse(200, inventory), jsonResponse(201, { estimate: { _id: 'e1' } }));
    const { onClose } = renderEditor({ kind: 'addon' });
    expect(screen.getByRole('dialog', { name: 'New add-on estimate' })).toBeInTheDocument();
    await screen.findByRole('option', { name: /Brake pads/ });
    await userEvent.type(screen.getByLabelText('Description'), 'Replace front pads');
    await userEvent.selectOptions(screen.getByLabelText('Part'), 'p1');
    await userEvent.type(screen.getByLabelText(/Notes for the customer/), 'Pads worn to 2mm');
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const [url, init] = fetch.mock.calls[1]!;
    expect(String(url)).toMatch(/\/api\/jobs\/job-1\/estimates$/);
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({
      kind: 'addon',
      notes: 'Pads worn to 2mm',
      lineItems: [
        { type: 'labor', description: 'Replace front pads', qty: 1, unitPrice: 2500 },
        { type: 'part', partId: 'p1', qty: 1 },
      ],
    });
  });

  it('revises a rejected estimate with a PUT and shows the customer’s reason', async () => {
    const estimate = {
      _id: 'est-9',
      status: 'rejected',
      revision: 1,
      notes: 'Old note',
      customerNote: 'Too expensive',
      lineItems: [{ type: 'labor', description: 'Wheel alignment', qty: 1, unitPrice: 2000 }],
    } as unknown as Estimate;
    const fetch = stubFetch(jsonResponse(200, inventory), jsonResponse(200, { estimate }));
    const { onClose } = renderEditor({ estimate });
    expect(screen.getByRole('dialog', { name: 'Revise estimate (new rev. 2)' })).toBeInTheDocument();
    expect(screen.getByText(/Too expensive/)).toBeInTheDocument();
    expect(screen.getByLabelText('Description')).toHaveValue('Wheel alignment');
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const [url, init] = fetch.mock.calls[1]!;
    expect(String(url)).toMatch(/\/api\/estimates\/est-9$/);
    expect(init?.method).toBe('PUT');
  });

  it('shows the server’s message and field errors when saving fails', async () => {
    stubFetch(
      jsonResponse(200, inventory),
      jsonResponse(422, { error: { code: 'VALIDATION', message: 'Some line items are invalid', fields: { 'lineItems.0.description': 'Too short' } } }),
    );
    const { onClose } = renderEditor();
    await userEvent.type(screen.getByLabelText('Description'), 'x');
    await screen.findByRole('option', { name: /Brake pads/ });
    await userEvent.selectOptions(screen.getByLabelText('Part'), 'p1');
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    const dialog = screen.getByRole('dialog');
    expect(await within(dialog).findByText('Some line items are invalid')).toBeInTheDocument();
    expect(within(dialog).getByText('Too short')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('Cancel closes without saving', async () => {
    const fetch = stubFetch(jsonResponse(200, inventory));
    const { onClose } = renderEditor();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
