'use client';

import React, { useEffect, useState, useMemo, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import styled from 'styled-components';
import { 
  Users, 
  Clock, 
  Receipt, 
  CheckCircle2, 
  AlertCircle, 
  Loader2,
  LayoutGrid,
  Search,
  Store,
  RefreshCw,
  ArrowRightLeft,
  Merge,
  Map as MapIcon,
  ShoppingBag,
  Bike,
  X
} from 'lucide-react';
import { useOutlet } from '@/contexts/OutletContext';
import LiveFloorMap from '@/components/pos/floorplan/LiveFloorMap';
import { usePersistedState } from '@/lib/usePersistedState';
import { 
  listTables, 
  listFloors,
  listActiveOrders, 
  type FloorResponse,
  createOrder, 
  transferOrderTable,
  mergeOrders,
  type OrderResponse,
} from '@/lib/api/clientAdmin';

const tint = (color: string, pct: number) => `color-mix(in srgb, ${color} ${pct}%, transparent)`;

const PageContainer = styled.div`
  min-height: calc(100dvh - 64px);
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 20px 24px 28px;
  color: var(--text-primary);

  @media (max-width: 1024px) {
    min-height: calc(100dvh - 60px);
    padding: 16px;
  }
`;

const PageHeader = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 16px;
  flex-wrap: wrap;

  h1 {
    font-size: 26px;
    font-weight: 800;
    margin: 0 0 4px;
    color: var(--text-primary);
  }
  p {
    margin: 0;
    font-size: 14px;
    color: var(--text-secondary);
  }
`;

const StatsRow = styled.div`
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;

  @media (max-width: 900px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
`;

const StatCard = styled.div<{ tone: string }>`
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 16px 18px;
  background: var(--bg-surface);
  border: 1px solid var(--component-border);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-sm);

  .icon {
    width: 44px;
    height: 44px;
    border-radius: var(--radius-md);
    display: flex;
    align-items: center;
    justify-content: center;
    background: ${p => tint(p.tone, 14)};
    color: ${p => p.tone};
    flex-shrink: 0;
  }
  .label {
    font-size: 12px;
    font-weight: 700;
    letter-spacing: 0.4px;
    text-transform: uppercase;
    color: var(--text-secondary);
  }
  .value {
    font-size: 26px;
    font-weight: 800;
    line-height: 1.1;
    color: var(--text-primary);
  }
`;

const ActionToolbar = styled.div`
  background: var(--bg-surface);
  padding: 12px 16px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  border: 1px solid var(--component-border);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-sm);

  @media (max-width: 1024px) {
    flex-direction: column;
    align-items: stretch;
  }
`;

const FloorTabs = styled.div`
  display: flex;
  gap: 4px;
  background: var(--bg-tertiary);
  padding: 4px;
  border-radius: var(--radius-md);
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
  scrollbar-width: none;
  &::-webkit-scrollbar { display: none; }
`;

const FloorTab = styled.button<{ active: boolean }>`
  padding: 8px 18px;
  border-radius: var(--radius-sm);
  border: none;
  background: ${p => p.active ? 'var(--primary)' : 'transparent'};
  color: ${p => p.active ? '#fff' : 'var(--text-secondary)'};
  font-weight: 700;
  font-size: 13px;
  cursor: pointer;
  box-shadow: ${p => p.active ? 'var(--shadow-sm)' : 'none'};
  transition: background 0.15s, color 0.15s;
  white-space: nowrap;

  &:hover {
    color: ${p => p.active ? '#fff' : 'var(--text-primary)'};
  }
`;

const ToolbarRight = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;

  @media (max-width: 640px) {
    flex-direction: column;
    align-items: stretch;
  }
`;

const SearchBox = styled.div`
  position: relative;

  input {
    background: var(--bg-secondary);
    color: var(--text-primary);
    border: 1px solid var(--component-border);
    padding: 10px 12px 10px 38px;
    border-radius: var(--radius-md);
    font-size: 13px;
    width: 240px;
    outline: none;
    box-sizing: border-box;

    @media (max-width: 1024px) {
      width: 100%;
    }

    &:focus {
      border-color: var(--primary);
      box-shadow: 0 0 0 3px ${tint('var(--primary)', 18)};
    }
  }

  svg {
    position: absolute;
    left: 12px;
    top: 50%;
    transform: translateY(-50%);
    color: var(--text-tertiary);
  }
`;

const IconButton = styled.button`
  width: 40px;
  height: 40px;
  border-radius: var(--radius-md);
  border: 1px solid var(--component-border);
  background: var(--bg-surface);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  color: var(--text-secondary);
  box-shadow: var(--shadow-sm);

  &:hover:not(:disabled) {
    background: var(--component-hover);
    color: var(--text-primary);
  }
`;

const MainContent = styled.div`
  flex: 1;
`;

const TableGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
  gap: 16px;

  @media (max-width: 480px) {
    grid-template-columns: repeat(auto-fill, minmax(130px, 1fr));
    gap: 12px;
  }
`;

const STATUS_THEMES = {
  AVAILABLE: { color: 'var(--success)' },
  IN_PROGRESS: { color: 'var(--warning)' },
  BILLED: { color: 'var(--info)' },
  DISABLED: { color: 'var(--text-tertiary)' },
};
const statusColor = (status: string) => STATUS_THEMES[status as keyof typeof STATUS_THEMES]?.color ?? 'var(--text-tertiary)';

const TableCard = styled.div<{ status: string; clickable: boolean }>`
  position: relative;
  background: var(--bg-surface);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-sm);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  min-height: 140px;
  cursor: ${p => p.clickable ? 'pointer' : 'not-allowed'};
  border: 1px solid var(--component-border);
  opacity: ${p => p.status === 'DISABLED' ? 0.6 : 1};
  transition: transform 0.15s ease, box-shadow 0.15s ease, border-color 0.15s ease;

  &:hover {
    ${p => p.clickable && `
      transform: translateY(-2px);
      box-shadow: var(--shadow-md);
      border-color: ${statusColor(p.status)};
    `}
  }
`;

const CardHeader = styled.div<{ status: string }>`
  background: ${p => tint(statusColor(p.status), 14)};
  color: ${p => statusColor(p.status)};
  border-bottom: 1px solid ${p => tint(statusColor(p.status), 22)};
  padding: 8px 14px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-weight: 800;
  font-size: 14px;
`;

const CardBody = styled.div<{ status: string }>`
  flex: 1;
  padding: 12px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  text-align: center;
`;

const TableTitle = styled.div`
  font-size: 13px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.4px;
`;

const Amount = styled.div`
  font-size: 22px;
  font-weight: 800;
  color: var(--text-primary);
  margin: 4px 0;
`;

const InfoRow = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-secondary);
`;

const BottomLegend = styled.div`
  background: var(--bg-surface);
  border: 1px solid var(--component-border);
  border-radius: var(--radius-lg);
  padding: 12px 18px;
  display: flex;
  gap: 24px;
  flex-wrap: wrap;
`;

const LegendItem = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  font-weight: 700;
  color: var(--text-secondary);
`;

const LegendColor = styled.div<{ bg: string }>`
  width: 12px;
  height: 12px;
  border-radius: 4px;
  background: ${p => p.bg};
`;

const LoadingOverlay = styled.div`
  position: absolute;
  inset: 0;
  background: ${tint('var(--bg-surface)', 70)};
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 10;
`;

const QuickOrderBtn = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 10px 16px;
  border-radius: var(--radius-md);
  border: 1px solid var(--primary);
  background: var(--bg-surface);
  color: var(--primary);
  font-weight: 700;
  font-size: 13px;
  cursor: pointer;
  transition: background 0.15s, color 0.15s;
  &:hover:not(:disabled) { background: var(--primary); color: #fff; }
  &:disabled { opacity: 0.6; cursor: wait; }
`;

const LayoutToggle = styled.div`
  display: inline-flex;
  background: var(--bg-tertiary);
  border-radius: var(--radius-md);
  padding: 4px;
  gap: 4px;

  button {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 7px 12px;
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text-secondary);
    font-weight: 700;
    font-size: 13px;
    cursor: pointer;
  }
  button.on {
    background: var(--primary);
    color: #fff;
    box-shadow: var(--shadow-sm);
  }
`;

const NewOrderBtn = styled(QuickOrderBtn)`
  background: var(--primary);
  color: #fff;
  box-shadow: var(--shadow-sm);
  &:hover:not(:disabled) { background: var(--primary-hover); border-color: var(--primary-hover); }
`;

const RunningStrip = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 16px;
  background: ${tint('var(--warning)', 12)};
  border: 1px solid ${tint('var(--warning)', 30)};
  border-radius: var(--radius-lg);
  overflow-x: auto;
  .label { font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.4px; color: var(--warning); white-space: nowrap; }
`;

const RunningChip = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: var(--radius-full);
  border: 1px solid var(--component-border);
  background: var(--bg-surface);
  color: var(--text-primary);
  font-size: 12px;
  cursor: pointer;
  white-space: nowrap;
  &:hover { border-color: var(--warning); }
  .muted { color: var(--text-secondary); }
`;

const CardMenuBtn = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: var(--radius-sm);
  border: 0;
  background: ${tint('currentColor', 14)};
  color: inherit;
  cursor: pointer;
  &:hover { background: ${tint('currentColor', 26)}; }
`;

const ModalBackdrop = styled.div`
  position: fixed;
  inset: 0;
  background: var(--bg-overlay);
  backdrop-filter: blur(3px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
  padding: 16px;
`;

const ModalCard = styled.div`
  background: var(--bg-surface);
  color: var(--text-primary);
  border: 1px solid var(--component-border);
  border-radius: var(--radius-xl);
  box-shadow: var(--shadow-premium);
  padding: 20px;
  width: 100%;
  max-width: 440px;
  max-height: 80dvh;
  overflow-y: auto;
`;

const ModalHead = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  margin-bottom: 16px;
`;

const ModalOption = styled.button`
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px;
  border-radius: var(--radius-md);
  border: 1px solid var(--component-border);
  background: var(--bg-secondary);
  color: var(--text-primary);
  font-weight: 700;
  font-size: 14px;
  cursor: pointer;
  &:hover:not(:disabled) { border-color: var(--primary); background: var(--primary-light); }
  &:disabled { opacity: 0.45; cursor: not-allowed; }
`;

const PickGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(90px, 1fr));
  gap: 8px;
`;

const PickBtn = styled.button`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 10px 6px;
  border-radius: var(--radius-md);
  border: 1px solid var(--component-border);
  background: var(--bg-secondary);
  color: var(--text-primary);
  cursor: pointer;
  span { font-size: 11px; color: var(--text-secondary); }
  &:hover:not(:disabled) { border-color: var(--success); background: ${tint('var(--success)', 12)}; }
  &:disabled { opacity: 0.5; cursor: wait; }
`;

function getTimeDifference(dateString: string) {
  const start = new Date(dateString).getTime();
  const now = new Date().getTime();
  const diff = Math.floor((now - start) / 60000); // minutes
  return diff < 60 ? `${diff}m` : `${Math.floor(diff / 60)}h ${diff % 60}m`;
}

export default function POSPage() {
  const router = useRouter();
  const { selectedOutletId, serviceMode } = useOutlet();
  const isQsr = serviceMode === 'QSR';
  
  const [tables, setTables] = useState<any[]>([]);
  const [orders, setOrders] = useState<OrderResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [floorList, setFloorList] = useState<FloorResponse[]>([]);
  // 'all', 'unassigned', or a floor id
  const [selectedFloor, setSelectedFloor] = useState('all');
  const [actionTable, setActionTable] = useState<any | null>(null);
  const [actionMode, setActionMode] = useState<'transfer' | 'merge' | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [creatingType, setCreatingType] = useState<string | null>(null);
  const [creatingOrderId, setCreatingOrderId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  // Grid cards or the floor as drawn; only offered while a single floor is selected
  const [layoutMode, setLayoutMode] = usePersistedState<'grid' | 'floor'>('fg_pos:layout', 'grid', { storage: 'local' });

  const stats = useMemo(() => {
    const activeOrdersMap = new Map<string, OrderResponse>();
    orders.forEach(order => {
      if (order.tableId && ['OPEN', 'KOT_SENT', 'SERVED', 'BILLED'].includes(order.status)) {
        activeOrdersMap.set(order.tableId, order);
      }
    });

    const data = tables.map(table => {
      const activeOrder = activeOrdersMap.get(table.id);
      let status = 'AVAILABLE';
      if (activeOrder) status = activeOrder.status === 'BILLED' ? 'BILLED' : 'IN_PROGRESS';
      else if (table.status === 'INACTIVE') status = 'DISABLED';
      return { ...table, status };
    });

    return {
      total: tables.length,
      vacant: data.filter(t => t.status === 'AVAILABLE').length,
      occupied: data.filter(t => t.status === 'IN_PROGRESS').length,
      billed: data.filter(t => t.status === 'BILLED').length,
    };
  }, [tables, orders]);

  const fetchData = useCallback(async () => {
    if (!selectedOutletId) return;
    // Not awaited with the rest: the tables should still show if floors fail to load
    listFloors(selectedOutletId)
      .then(data => setFloorList(data || []))
      .catch(err => console.error("Failed to fetch floors:", err));
    try {
      const [tablesData, ordersData] = await Promise.all([
        listTables(selectedOutletId),
        listActiveOrders(selectedOutletId)
      ]);
      setTables(tablesData || []);
      setOrders(ordersData || []);
    } catch (err) {
      console.error("Failed to fetch POS data:", err);
    } finally {
      setLoading(false);
    }
  }, [selectedOutletId]);

  const counterStats = useMemo(() => {
    const running = orders.filter(o => ['OPEN', 'KOT_SENT', 'SERVED', 'BILLED'].includes(o.status));
    return {
      running: running.length,
      kitchen: running.filter(o => o.status === 'KOT_SENT').length,
      ready: running.filter(o => o.status === 'SERVED').length,
      toPay: running.filter(o => o.status === 'BILLED' || o.status === 'OPEN').length,
    };
  }, [orders]);

  useEffect(() => {
    if (!selectedOutletId) {
      setLoading(false);
      return;
    }
    fetchData();
    const interval = setInterval(fetchData, 15000);
    const onVisible = () => { if (document.visibilityState === 'visible') fetchData(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [selectedOutletId, fetchData]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await fetchData();
    setRefreshing(false);
  };

  const tableData = useMemo(() => {
    if (!selectedOutletId) return [];
    const activeOrdersMap = new Map<string, OrderResponse>();
    orders.forEach(order => {
      if (order.tableId && ['OPEN', 'KOT_SENT', 'SERVED', 'BILLED'].includes(order.status)) {
        activeOrdersMap.set(order.tableId, order);
      }
    });

    return tables.map(table => {
      const activeOrder = activeOrdersMap.get(table.id);
      let status = 'AVAILABLE';
      let statusText = 'Vacant';
      
      if (activeOrder) {
        if (activeOrder.status === 'BILLED') {
          status = 'BILLED';
          statusText = 'Billed';
        } else {
          status = 'IN_PROGRESS';
          statusText = 'Running';
        }
      } else if (table.status === 'INACTIVE') {
        status = 'DISABLED';
        statusText = 'N/A';
      }

      return {
        ...table,
        status,
        statusText,
        activeOrder
      };
    });
  }, [tables, orders, selectedOutletId]);

  const floors = useMemo(() => {
    const ids = new Set(floorList.map(f => f.id));
    const options = [{ id: 'all', name: 'All' }, ...floorList.map(f => ({ id: f.id, name: f.name }))];
    if (floorList.length > 0 && tableData.some(t => !ids.has(t.floorId))) {
      options.push({ id: 'unassigned', name: 'Unassigned' });
    }
    return options;
  }, [floorList, tableData]);

  // The selected floor can disappear (deleted, or the outlet changed)
  const activeFloor = floors.some(f => f.id === selectedFloor) ? selectedFloor : 'all';

  const filteredTables = useMemo(() => {
    const ids = new Set(floorList.map(f => f.id));
    return tableData
      .filter(t => activeFloor === 'all' || (activeFloor === 'unassigned' ? !ids.has(t.floorId) : t.floorId === activeFloor))
      .filter(t => t.tableCode.toLowerCase().includes(searchQuery.toLowerCase()));
  }, [tableData, floorList, activeFloor, searchQuery]);

  const filteredFloorTables = useMemo(
    () => tableData.filter(t => t.floorId === activeFloor),
    [tableData, activeFloor]
  );
  const activeFloorObj = floorList.find(f => f.id === activeFloor) ?? null;
  const floorMode = !isQsr && layoutMode === 'floor' && !!activeFloorObj;

  const runningTakeaway = useMemo(
    () => orders.filter(o => !o.tableId && o.orderType !== 'DINE_IN' && ['OPEN', 'KOT_SENT', 'SERVED', 'BILLED'].includes(o.status)),
    [orders]
  );

  // Nothing is created yet: the order is made when the first items are sent
  const handleQuickOrder = (orderType: 'TAKEAWAY' | 'DELIVERY') => {
    router.push(`/orders/new?orderType=${orderType}&step=2`);
  };

  const closeAction = () => {
    setActionTable(null);
    setActionMode(null);
    setActionError(null);
  };

  const runTransfer = async (target: any) => {
    if (!actionTable?.activeOrder) return;
    try {
      setActionBusy(true);
      setActionError(null);
      await transferOrderTable(actionTable.activeOrder.id, target.id);
      closeAction();
      await fetchData();
    } catch (err: any) {
      setActionError(err?.message || 'Could not move the order');
    } finally {
      setActionBusy(false);
    }
  };

  const runMerge = async (source: any) => {
    if (!actionTable?.activeOrder || !source.activeOrder) return;
    try {
      setActionBusy(true);
      setActionError(null);
      await mergeOrders(actionTable.activeOrder.id, source.activeOrder.id);
      closeAction();
      await fetchData();
    } catch (err: any) {
      setActionError(err?.message || 'Could not merge the orders');
    } finally {
      setActionBusy(false);
    }
  };

  const handleTableClick = (table: any) => {
    if (table.status === 'DISABLED') return;
    if (table.activeOrder) {
      router.push(`/orders/new?orderId=${table.activeOrder.id}&step=2`);
    } else {
      // Empty table: open the menu as a draft; the order is created when items are sent
      router.push(`/orders/new?orderType=DINE_IN&tableId=${table.id}&step=2`);
    }
  };

  if (!selectedOutletId) {
    return (
      <PageContainer>
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', height: '60vh', textAlign: 'center', gap: 20 }}>
          <Store size={80} style={{ color: 'var(--text-tertiary)' }} />
          <div>
            <h2 style={{ fontSize: 26, fontWeight: 900 }}>Select Outlet To Start</h2>
            <p style={{ color: 'var(--text-secondary)' }}>Choose an outlet from the top header to see your floor map.</p>
          </div>
        </div>
      </PageContainer>
    );
  }

  if (loading) {
    return (
      <PageContainer>
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '50vh' }}>
          <Loader2 size={48} style={{ animation: 'spin 1s linear infinite', color: 'var(--primary)' }} />
        </div>
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      <PageHeader>
        <div>
          <h1>POS</h1>
          <p>{isQsr ? 'Counter orders at a glance. Start the next order or pick up a running one.' : 'Live view of your floor. Tap a table to start or continue an order.'}</p>
        </div>
        <IconButton title="Refresh data" aria-label="Refresh data" onClick={handleRefresh} disabled={refreshing}>
          <RefreshCw size={18} style={refreshing ? { animation: 'spin 1s linear infinite' } : undefined} />
        </IconButton>
      </PageHeader>

      <StatsRow>
        {(isQsr
          ? [
              { label: 'Running orders', value: counterStats.running, tone: 'var(--primary)', icon: <Receipt size={20} /> },
              { label: 'In kitchen', value: counterStats.kitchen, tone: 'var(--warning)', icon: <Clock size={20} /> },
              { label: 'Ready to collect', value: counterStats.ready, tone: 'var(--success)', icon: <CheckCircle2 size={20} /> },
              { label: 'Waiting payment', value: counterStats.toPay, tone: 'var(--info)', icon: <AlertCircle size={20} /> },
            ]
          : [
              { label: 'Total tables', value: stats.total, tone: 'var(--primary)', icon: <LayoutGrid size={20} /> },
              { label: 'Vacant', value: stats.vacant, tone: 'var(--success)', icon: <CheckCircle2 size={20} /> },
              { label: 'Occupied', value: stats.occupied, tone: 'var(--warning)', icon: <Users size={20} /> },
              { label: 'Billed', value: stats.billed, tone: 'var(--info)', icon: <Receipt size={20} /> },
            ]
        ).map(c => (
          <StatCard key={c.label} tone={c.tone}>
            <div className="icon">{c.icon}</div>
            <div>
              <div className="label">{c.label}</div>
              <div className="value">{c.value}</div>
            </div>
          </StatCard>
        ))}
      </StatsRow>

      <ActionToolbar>
        <FloorTabs style={isQsr ? { visibility: 'hidden' } : undefined}>
          {floors.map(floor => (
            <FloorTab 
              key={floor.id} 
              active={activeFloor === floor.id}
              onClick={() => setSelectedFloor(floor.id)}
            >
              {floor.name}
            </FloorTab>
          ))}
        </FloorTabs>

        <ToolbarRight className="toolbar-right">
          {isQsr && (
            <NewOrderBtn
              onClick={() => handleQuickOrder('TAKEAWAY')}
              disabled={!!creatingType}
            >
              + New order
            </NewOrderBtn>
          )}
          {!isQsr && (
          <QuickOrderBtn onClick={() => handleQuickOrder('TAKEAWAY')} disabled={!!creatingType}>
            {creatingType === 'TAKEAWAY' ? <Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} /> : <ShoppingBag size={16} />} Takeaway
          </QuickOrderBtn>
          )}
          <QuickOrderBtn onClick={() => handleQuickOrder('DELIVERY')} disabled={!!creatingType}>
            {creatingType === 'DELIVERY' ? <Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} /> : <Bike size={16} />} Delivery
          </QuickOrderBtn>
          {!isQsr && activeFloorObj && (
            <LayoutToggle role="group" aria-label="Table layout">
              <button type="button" className={layoutMode === 'grid' ? 'on' : ''} onClick={() => setLayoutMode('grid')}>
                <LayoutGrid size={14} /> Grid
              </button>
              <button type="button" className={layoutMode === 'floor' ? 'on' : ''} onClick={() => setLayoutMode('floor')}>
                <MapIcon size={14} /> Floor
              </button>
            </LayoutToggle>
          )}
          <SearchBox className="search-box">
            <Search size={16} />
            <input 
              placeholder="Search table number..." 
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </SearchBox>
        </ToolbarRight>
      </ActionToolbar>

      {!isQsr && runningTakeaway.length > 0 && (
        <RunningStrip>
          <span className="label">Running takeaway / delivery</span>
          {runningTakeaway.map(o => (
            <RunningChip key={o.id} onClick={() => router.push(`/orders/new?orderId=${o.id}&step=2`)}>
              {o.orderType === 'DELIVERY' ? <Bike size={13} /> : <ShoppingBag size={13} />}
              <b>#{o.id.slice(0, 5).toUpperCase()}</b>
              <span>₹{o.grandTotal}</span>
              <span className="muted">{o.status.replace('_', ' ')} · {getTimeDifference(o.createdAt)}</span>
            </RunningChip>
          ))}
        </RunningStrip>
      )}

      {isQsr && (
        <MainContent>
          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 12, textTransform: 'uppercase', letterSpacing: 0.4 }}>
            Counter · {orders.filter(o => ['OPEN', 'KOT_SENT', 'SERVED', 'BILLED'].includes(o.status)).length} running
          </div>
          <TableGrid className="table-grid">
            {orders
              .filter(o => ['OPEN', 'KOT_SENT', 'SERVED', 'BILLED'].includes(o.status))
              .map(o => (
                <TableCard
                  key={o.id}
                  status={o.status === 'BILLED' ? 'BILLED' : 'IN_PROGRESS'}
                  clickable
                  onClick={() => router.push(`/orders/new?orderId=${o.id}&step=2`)}
                >
                  <CardHeader status={o.status === 'BILLED' ? 'BILLED' : 'IN_PROGRESS'}>
                    <span>#{o.id.slice(0, 5).toUpperCase()}</span>
                    {o.orderType === 'DELIVERY' ? <Bike size={12} /> : o.orderType === 'DINE_IN' ? <Users size={12} /> : <ShoppingBag size={12} />}
                  </CardHeader>
                  <CardBody status={o.status === 'BILLED' ? 'BILLED' : 'IN_PROGRESS'}>
                    <Amount>₹{o.grandTotal}</Amount>
                    <InfoRow><Clock size={12} /> {getTimeDifference(o.createdAt)}</InfoRow>
                    <InfoRow style={{ marginTop: 8 }}>{o.status.replace('_', ' ')}</InfoRow>
                  </CardBody>
                </TableCard>
              ))}
          </TableGrid>
          {orders.every(o => !['OPEN', 'KOT_SENT', 'SERVED', 'BILLED'].includes(o.status)) && (
            <div style={{ textAlign: 'center', padding: '80px 0', color: 'var(--text-tertiary)' }}>
              <ShoppingBag size={64} style={{ opacity: 0.15, marginBottom: 12 }} />
              <div style={{ fontSize: 18, fontWeight: 700 }}>No running orders</div>
              <div style={{ fontSize: 13 }}>Tap “+ New order” to start the next customer.</div>
            </div>
          )}
        </MainContent>
      )}

      {!isQsr && floorMode && activeFloorObj && (
      <MainContent>
        <LiveFloorMap
          floor={activeFloorObj}
          tables={filteredFloorTables}
          matches={(t) => t.tableCode.toLowerCase().includes(searchQuery.toLowerCase())}
          busyTableId={creatingOrderId}
          onOpen={handleTableClick}
          onMove={(t) => { setActionTable(t); setActionMode(null); setActionError(null); }}
        />
      </MainContent>
      )}

      {!isQsr && !floorMode && (
      <MainContent>
        <TableGrid className="table-grid">
          {filteredTables.map(table => {
            const tone = statusColor(table.status);
            return (
              <TableCard 
                key={table.id} 
                status={table.status} 
                clickable={table.status !== 'DISABLED'}
                onClick={() => handleTableClick(table)}
              >
                {creatingOrderId === table.id && (
                  <LoadingOverlay>
                    <Loader2 size={24} style={{ animation: 'spin 1s linear infinite', color: 'var(--primary)' }} />
                  </LoadingOverlay>
                )}
                <CardHeader status={table.status}>
                  <span>{table.tableCode}</span>
                  {table.activeOrder ? (
                    <CardMenuBtn
                      title="Move or merge table"
                      onClick={(e) => { e.stopPropagation(); setActionTable(table); setActionMode(null); setActionError(null); }}
                    >
                      <ArrowRightLeft size={13} strokeWidth={3} />
                    </CardMenuBtn>
                  ) : (
                    <Users size={12} strokeWidth={3} />
                  )}
                </CardHeader>
                <CardBody status={table.status}>
                  {!table.activeOrder ? (
                    <TableTitle style={{ color: tone }}>{table.statusText}</TableTitle>
                  ) : (
                    <>
                      <Amount>₹{table.activeOrder.grandTotal}</Amount>
                      <InfoRow>
                        <Clock size={12} /> {getTimeDifference(table.activeOrder.createdAt)}
                      </InfoRow>
                    </>
                  )}
                  <InfoRow style={{ marginTop: 8 }}>
                    <Users size={10} /> PAX: {table.capacity}
                  </InfoRow>
                </CardBody>
              </TableCard>
            );
          })}
        </TableGrid>

        {filteredTables.length === 0 && (
          <div style={{ textAlign: 'center', padding: '100px 0', color: 'var(--text-tertiary)' }}>
            <LayoutGrid size={80} style={{ opacity: 0.1, marginBottom: 16 }} />
            <div style={{ fontSize: 18, fontWeight: 700 }}>No Tables Available</div>
            <div style={{ fontSize: 13 }}>Try searching for a different number or changing floor.</div>
          </div>
        )}
      </MainContent>
      )}

      {!isQsr && (
      <BottomLegend className="bottom-legend">
        <LegendItem><LegendColor bg="var(--success)" /> Available</LegendItem>
        <LegendItem><LegendColor bg="var(--warning)" /> Occupied</LegendItem>
        <LegendItem><LegendColor bg="var(--info)" /> Billed</LegendItem>
        <LegendItem><LegendColor bg="var(--text-tertiary)" /> Unavailable</LegendItem>
      </BottomLegend>
      )}
      
      {actionTable && actionTable.activeOrder && (
        <ModalBackdrop onClick={closeAction}>
          <ModalCard onClick={(e) => e.stopPropagation()}>
            <ModalHead>
              <div>
                <div style={{ fontWeight: 800, fontSize: 16 }}>Table {actionTable.tableCode}</div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  ₹{actionTable.activeOrder.grandTotal} · {actionTable.activeOrder.items?.length ?? 0} items
                </div>
              </div>
              <IconButton onClick={closeAction} aria-label="Close"><X size={18} /></IconButton>
            </ModalHead>

            {!actionMode && (
              <div style={{ display: 'grid', gap: 10 }}>
                <ModalOption onClick={() => setActionMode('transfer')}>
                  <ArrowRightLeft size={18} /> Move to another table
                </ModalOption>
                <ModalOption
                  onClick={() => setActionMode('merge')}
                  disabled={actionTable.status === 'BILLED'}
                  title={actionTable.status === 'BILLED' ? 'Billed tables cannot be merged' : undefined}
                >
                  <Merge size={18} /> Merge with another table
                </ModalOption>
              </div>
            )}

            {actionMode && (
              <>
                <div style={{ fontSize: 13, fontWeight: 700, margin: '4px 0 10px' }}>
                  {actionMode === 'transfer' ? 'Select a vacant table' : 'Select the table to merge into this one'}
                </div>
                <PickGrid>
                  {tableData
                    .filter(t => t.id !== actionTable.id)
                    .filter(t => actionMode === 'transfer'
                      ? t.status === 'AVAILABLE'
                      : t.activeOrder && t.status === 'IN_PROGRESS')
                    .map(t => (
                      <PickBtn
                        key={t.id}
                        disabled={actionBusy}
                        onClick={() => (actionMode === 'transfer' ? runTransfer(t) : runMerge(t))}
                      >
                        <b>{t.tableCode}</b>
                        <span>{t.activeOrder ? `₹${t.activeOrder.grandTotal}` : `${t.capacity} pax`}</span>
                      </PickBtn>
                    ))}
                </PickGrid>
                {tableData.filter(t => t.id !== actionTable.id).filter(t => actionMode === 'transfer'
                  ? t.status === 'AVAILABLE' : t.activeOrder && t.status === 'IN_PROGRESS').length === 0 && (
                  <div style={{ color: 'var(--text-tertiary)', fontSize: 13, padding: '12px 0' }}>
                    {actionMode === 'transfer' ? 'No vacant tables right now.' : 'No other running tables to merge.'}
                  </div>
                )}
                <button
                  onClick={() => { setActionMode(null); setActionError(null); }}
                  style={{ marginTop: 12, background: 'none', border: 0, color: 'var(--primary)', cursor: 'pointer', fontWeight: 700 }}
                >
                  ← Back
                </button>
              </>
            )}

            {actionError && (
              <div role="alert" style={{ marginTop: 12, padding: '10px 12px', borderRadius: 10, background: 'var(--danger-light)', color: 'var(--danger)', fontSize: 13, fontWeight: 600 }}>
                {actionError}
              </div>
            )}
          </ModalCard>
        </ModalBackdrop>
      )}

      <style jsx global>{`
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @media (max-width: 640px) {
          .toolbar-right {
             flex-direction: column !important;
             align-items: stretch !important;
          }
          .search-box {
            max-width: none !important;
            width: 100% !important;
          }
          .table-grid {
            grid-template-columns: repeat(2, 1fr) !important;
            gap: 12px !important;
          }
          .bottom-legend {
             flex-wrap: wrap !important;
             justify-content: center !important;
             gap: 12px !important;
          }
        }
        @media (max-width: 380px) {
          .table-grid {
            grid-template-columns: 1fr !important;
          }
        }
      `}</style>
    </PageContainer>
  );
}
