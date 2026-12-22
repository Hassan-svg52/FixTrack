import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ChartFrame, ColumnChart } from '../../src/components/charts/Charts';
import { Badge, StatusBadge } from '../../src/components/ui/Badge';
import { Button } from '../../src/components/ui/Button';
import { DataTable } from '../../src/components/ui/DataTable';
import { Field, Input } from '../../src/components/ui/Field';
import { QueryView } from '../../src/components/ui/States';
import { useForm } from '../../src/hooks/useForm';
import { ApiError } from '../../src/lib/api';

describe('Field + Input (NFR-3.2 inline errors)', () => {
  it('links the label, and announces the error on the control', () => {
    render(<Field label="Plate" error="Enter a plate">{(p) => <Input {...p} />}</Field>);
    const input = screen.getByLabelText('Plate');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Enter a plate');
  });

  it('shows a hint when there is no error', () => {
    render(<Field label="VIN" hint="Optional">{(p) => <Input {...p} />}</Field>);
    expect(screen.getByLabelText('VIN')).not.toHaveAttribute('aria-invalid');
    expect(screen.getByLabelText('VIN')).toHaveAccessibleDescription('Optional');
  });
});

describe('Button', () => {
  it('is disabled and busy while loading, so a form cannot be sent twice', async () => {
    const onClick = vi.fn();
    render(<Button loading onClick={onClick}>Save</Button>);
    const b = screen.getByRole('button', { name: 'Save' });
    expect(b).toBeDisabled();
    expect(b).toHaveAttribute('aria-busy', 'true');
    await userEvent.click(b);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('defaults to type="button" so it never submits a form by accident', () => {
    render(<Button>Go</Button>);
    expect(screen.getByRole('button')).toHaveAttribute('type', 'button');
  });
});

describe('Badges carry text, not just colour', () => {
  it('renders the readable status label', () => {
    render(<StatusBadge status="ready_for_pickup" />);
    expect(screen.getByText('Ready for Pickup')).toBeInTheDocument();
  });
  it('renders arbitrary badge content', () => {
    render(<Badge tone="danger">Overdue</Badge>);
    expect(screen.getByText('Overdue')).toBeInTheDocument();
  });
});

describe('DataTable (table on desktop, cards on mobile)', () => {
  const rows = [
    { id: '1', ro: 'RO-1', total: 10 },
    { id: '2', ro: 'RO-2', total: 20 },
  ];
  const columns = [
    { key: 'ro', header: 'RO', cell: (r: (typeof rows)[number]) => r.ro },
    { key: 'total', header: 'Total', cell: (r: (typeof rows)[number]) => r.total, hideOnMobile: true },
  ];

  it('renders a real table with headers and one row per item', () => {
    render(<DataTable rows={rows} columns={columns} rowKey={(r) => r.id} />);
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['RO', 'Total']);
    expect(within(table).getAllByRole('row')).toHaveLength(3);
  });

  it('hides marked columns in the mobile cards', () => {
    render(<DataTable rows={rows} columns={columns} rowKey={(r) => r.id} />);
    const cards = screen.getAllByRole('listitem');
    expect(cards).toHaveLength(2);
    expect(within(cards[0]!).queryByText('Total')).not.toBeInTheDocument();
  });

  it('opens a row by click or keyboard', () => {
    const onRowClick = vi.fn();
    render(<DataTable rows={rows} columns={columns} rowKey={(r) => r.id} onRowClick={onRowClick} />);
    const tableRows = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    fireEvent.click(tableRows[0]!);
    fireEvent.keyDown(tableRows[1]!, { key: 'Enter' });
    expect(onRowClick.mock.calls.map((c) => c[0].id)).toEqual(['1', '2']);
  });

  it('shows the empty state when there are no rows', () => {
    render(<DataTable rows={[]} columns={columns} rowKey={(r) => r.id} empty={<p>No jobs yet</p>} />);
    expect(screen.getByText('No jobs yet')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});

describe('QueryView (loading, error with retry, content)', () => {
  const q = (over: object) => ({ data: undefined, isPending: false, isError: false, error: null, refetch: vi.fn(), ...over });

  it('shows a loading state', () => {
    render(<QueryView query={q({ isPending: true })} loadingLabel="Loading jobs…">{() => null}</QueryView>);
    expect(screen.getByText('Loading jobs…')).toBeInTheDocument();
  });

  it('shows a friendly error and retries on request', async () => {
    const query = q({ isError: true, error: new ApiError('Cannot reach the server. Check your connection and try again.', 0, 'NETWORK') });
    render(<QueryView query={query}>{() => null}</QueryView>);
    expect(screen.getByRole('alert')).toHaveTextContent('Cannot reach the server');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(query.refetch).toHaveBeenCalledOnce();
  });

  it('renders content once data arrives', () => {
    render(<QueryView query={q({ data: { n: 3 } })}>{(d: { n: number }) => <p>{d.n} jobs</p>}</QueryView>);
    expect(screen.getByText('3 jobs')).toBeInTheDocument();
  });
});

describe('Charts are accessible', () => {
  const data = [
    { key: 'a', label: 'Mon 1 Jun', short: 'Mon', value: 120 },
    { key: 'b', label: 'Tue 2 Jun', short: 'Tue', value: 0 },
    { key: 'c', label: 'Wed 3 Jun', short: 'Wed', value: 80 },
  ];

  it('every chart can be switched to a table', async () => {
    render(
      <ChartFrame title="Revenue" table={<table><tbody><tr><td>table view</td></tr></tbody></table>}>
        <p>chart view</p>
      </ChartFrame>,
    );
    const toggle = screen.getByRole('button', { name: 'Table' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(toggle);
    expect(screen.getByText('table view')).toBeInTheDocument();
    expect(screen.queryByText('chart view')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Chart' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('column chart values can be read with the arrow keys', () => {
    const { container } = render(<ColumnChart data={data} label="Revenue by day" format={(n) => `$${n}`} />);
    const focusable = container.querySelector('[tabindex="0"]')!;
    fireEvent.keyDown(focusable, { key: 'ArrowRight' });
    expect(screen.getByText('Mon 1 Jun')).toBeInTheDocument();
    expect(screen.getByText('$120')).toBeInTheDocument();
    fireEvent.keyDown(focusable, { key: 'ArrowRight' });
    expect(screen.getByText('Tue 2 Jun')).toBeInTheDocument();
  });

  it('says so when there is no data, instead of drawing an empty axis', () => {
    render(<ColumnChart data={[]} label="Revenue" format={String} />);
    expect(screen.getByText('No data in this range.')).toBeInTheDocument();
  });
});

describe('useForm hook', () => {
  const validate = (v: { email: string }) => ({ email: v.email ? '' : 'Enter your email' });

  it('runs client validation and clears a field error as the user types', () => {
    const { result } = renderHook(() => useForm({ email: '' }, validate));
    act(() => void result.current.check());
    expect(result.current.errors).toEqual({ email: 'Enter your email' });
    act(() => result.current.set('email', 'a'));
    expect(result.current.errors).toEqual({});
    let ok = false;
    act(() => void (ok = result.current.check()));
    expect(ok).toBe(true);
  });

  it('maps server field errors onto the form and shows the message', () => {
    const { result } = renderHook(() => useForm({ email: '' }));
    act(() => result.current.applyServerError(new ApiError('An account with this email already exists.', 409, 'DUPLICATE', { email: 'An account with this email already exists.' })));
    expect(result.current.errors.email).toBe('An account with this email already exists.');
    expect(result.current.formError).toBe('An account with this email already exists.');
  });

  it('hides unexpected errors behind a generic message', () => {
    const { result } = renderHook(() => useForm({ email: '' }));
    act(() => result.current.applyServerError(new Error('boom')));
    expect(result.current.formError).toBe('Something went wrong. Please try again.');
  });

  it('resets values and errors', () => {
    const { result } = renderHook(() => useForm({ email: 'x' }, validate));
    act(() => result.current.set('email', 'changed'));
    act(() => result.current.reset());
    expect(result.current.values).toEqual({ email: 'x' });
    expect(result.current.formError).toBeNull();
  });
});
