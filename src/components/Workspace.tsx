import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bell,
  Bot,
  CheckCircle2,
  ClipboardCheck,
  Compass,
  Cpu,
  FileText,
  LogOut,
  Map as MapIcon,
  Menu,
  Package,
  Play,
  RefreshCw,
  RotateCcw,
  Send,
  Shield,
  Truck,
  X,
} from 'lucide-react';
import {
  AgentExecutionRecord,
  AgentName,
  AgentStatus,
  ApprovalRecord,
  ApprovalStatus,
  AuditLogEntry,
  Incident,
  IncidentStatus,
  NotificationItem,
  ResourceItem,
  RoadHazard,
  RouteAgentOutput,
  SensorReading,
  SeverityLevel,
  UserProfile,
  UserRole,
  VehicleItem,
  WeatherRecord,
} from '../../shared/types/index.ts';
import { apiRequest, getAuthToken } from '../lib/api.ts';
import { SensorTrendChart } from './SensorCharts.tsx';
import { EmergencyMap } from './EmergencyMap.tsx';

export type WorkspaceTab =
  | 'overview'
  | 'monitoring'
  | 'map'
  | 'agents'
  | 'supplies'
  | 'vehicles'
  | 'report'
  | 'assistant'
  | 'demo';

interface WorkspaceProps {
  user: UserProfile;
  initialTab?: WorkspaceTab;
  quotaExceeded: boolean;
  onBackToLanding: () => void;
  onSignOut: () => void;
}

interface AgentSummaryCard {
  agentName: AgentName;
  displayName: string;
  purpose: string;
  status: AgentStatus;
  latestTask: string;
  latestOutput: unknown;
  lastExecutionTime: string | null;
  executionTimeMs: number;
  error: string | null;
}

interface DashboardSummary {
  metrics: {
    activeIncidents: number;
    pendingVerification: number;
    availableVehicles: number;
    totalVehicles: number;
    totalResourceUnits: number;
    lowStockCount: number;
    pendingApprovals: number;
    completedOperations: number;
  };
  rescueBases: Array<{ id: string; name: string; latitude: number; longitude: number }>;
}

const NAV_ITEMS: Array<{ id: WorkspaceTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Command Overview', icon: Activity },
  { id: 'monitoring', label: 'Sensors & Weather', icon: Cpu },
  { id: 'map', label: 'Map & Safe Routes', icon: MapIcon },
  { id: 'agents', label: 'AI Agents & Approvals', icon: ClipboardCheck },
  { id: 'supplies', label: 'Relief Supplies', icon: Package },
  { id: 'vehicles', label: 'Emergency Fleet', icon: Truck },
  { id: 'report', label: 'Submit Report', icon: FileText },
  { id: 'assistant', label: 'AI Assistant', icon: Bot },
  { id: 'demo', label: 'Demo & Audit', icon: Play },
];

export const Workspace: React.FC<WorkspaceProps> = ({
  user,
  initialTab = 'overview',
  quotaExceeded,
  onBackToLanding,
  onSignOut,
}) => {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(initialTab);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [sensors, setSensors] = useState<SensorReading[]>([]);
  const [weather, setWeather] = useState<WeatherRecord | null>(null);
  const [agents, setAgents] = useState<AgentSummaryCard[]>([]);
  const [executions, setExecutions] = useState<AgentExecutionRecord[]>([]);
  const [approvals, setApprovals] = useState<ApprovalRecord[]>([]);
  const [resources, setResources] = useState<ResourceItem[]>([]);
  const [vehicles, setVehicles] = useState<VehicleItem[]>([]);
  const [hazards, setHazards] = useState<RoadHazard[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);

  const [activeRoute, setActiveRoute] = useState<RouteAgentOutput | null>(null);
  const [selectedIncidentId, setSelectedIncidentId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [bannerMessage, setBannerMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const canRespond =
    user.role === UserRole.ADMIN ||
    user.role === UserRole.RESPONDER ||
    user.role === UserRole.LOGISTICS_MANAGER;
  const canManageSupplies =
    user.role === UserRole.ADMIN || user.role === UserRole.LOGISTICS_MANAGER;
  const isAdmin = user.role === UserRole.ADMIN;

  const notify = (type: 'ok' | 'err', text: string) => {
    setBannerMessage({ type, text });
    setTimeout(() => setBannerMessage(null), 6000);
  };

  const loadAllData = useCallback(async () => {
    try {
      const [sumRes, incRes, senRes, wthRes, agRes, resRes, vehRes, rteRes, notRes] =
        await Promise.all([
          apiRequest<DashboardSummary>('/dashboard/summary'),
          apiRequest<{ incidents: Incident[] }>('/incidents'),
          apiRequest<{ sensors: SensorReading[] }>('/sensors'),
          apiRequest<{ current: WeatherRecord }>('/weather'),
          apiRequest<{ agents: AgentSummaryCard[]; executions: AgentExecutionRecord[] }>('/agents'),
          apiRequest<{ resources: ResourceItem[] }>('/resources'),
          apiRequest<{ vehicles: VehicleItem[] }>('/vehicles'),
          apiRequest<{ hazards: RoadHazard[] }>('/routes'),
          apiRequest<{ notifications: NotificationItem[] }>('/notifications'),
        ]);

      setSummary(sumRes);
      setIncidents(incRes.incidents);
      if (incRes.incidents.length > 0 && !selectedIncidentId) {
        setSelectedIncidentId(incRes.incidents[0].id);
      }
      setSensors(senRes.sensors);
      setWeather(wthRes.current);
      setAgents(agRes.agents);
      setExecutions(agRes.executions);
      setResources(resRes.resources);
      setVehicles(vehRes.vehicles);
      setHazards(rteRes.hazards);
      setNotifications(notRes.notifications);

      if (canRespond) {
        const aprRes = await apiRequest<{ approvals: ApprovalRecord[] }>('/approvals');
        setApprovals(aprRes.approvals);
      }
      if (isAdmin) {
        const audRes = await apiRequest<{ logs: AuditLogEntry[] }>('/audit-logs');
        setAuditLogs(audRes.logs);
      }
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Failed to load workspace data.');
    } finally {
      setLoading(false);
    }
  }, [canRespond, isAdmin, selectedIncidentId]);

  useEffect(() => {
    void loadAllData();
  }, [loadAllData]);

  // Real-time SSE notification listener
  useEffect(() => {
    const token = getAuthToken();
    if (!token) return;
    const es = new EventSource('/api/notifications/stream');
    es.addEventListener('notification', (ev) => {
      try {
        const item = JSON.parse((ev as MessageEvent).data) as NotificationItem;
        setNotifications((prev) => [item, ...prev.slice(0, 49)]);
      } catch {
        // ignore malformed SSE event
      }
    });
    es.addEventListener('incident', () => {
      void loadAllData();
    });
    es.addEventListener('approval_updated', () => {
      void loadAllData();
    });
    return () => {
      es.close();
    };
  }, [loadAllData]);

  // Sensor Manual Entry State
  const [sensorForm, setSensorForm] = useState({
    sensor_id: 'WATER-MANUAL-01',
    sensor_type: 'WATER_LEVEL' as 'RAIN_GAUGE' | 'WATER_LEVEL',
    location_name: 'Musi Basin / Hyderabad Central',
    value: '3.15',
    unit: 'm',
    latitude: '17.385',
    longitude: '78.4867',
  });

  async function handleManualSensorSubmit(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await apiRequest<{
        reading: SensorReading;
        detectionTriggered: boolean;
        reason: string;
      }>('/sensors/manual', {
        method: 'POST',
        body: JSON.stringify({
          ...sensorForm,
          value: Number(sensorForm.value),
          latitude: Number(sensorForm.latitude),
          longitude: Number(sensorForm.longitude),
          timestamp: new Date().toISOString(),
          is_demo: Boolean(user.isDemo),
        }),
      });
      notify(
        res.detectionTriggered ? 'err' : 'ok',
        `${res.reading.sensorId} recorded (${res.reading.validationStatus}): ${res.reason}`
      );
      await loadAllData();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Sensor submission failed.');
    }
  }

  // Incident Report Form State
  const [reportForm, setReportForm] = useState({
    title: '',
    incident_type: 'FLOOD_REPORT',
    location_name: 'Musi Basin / Hyderabad Central',
    latitude: '17.385',
    longitude: '78.4867',
    severity: SeverityLevel.HIGH,
    affected_estimate: '',
    description: '',
    contact_info: '',
    runCoordinator: true,
  });

  async function handleReportSubmit(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await apiRequest<{ incident: Incident }>('/incidents', {
        method: 'POST',
        body: JSON.stringify({
          ...reportForm,
          latitude: Number(reportForm.latitude),
          longitude: Number(reportForm.longitude),
          affected_estimate: reportForm.affected_estimate
            ? Number(reportForm.affected_estimate)
            : null,
          runCoordinator: canRespond && reportForm.runCoordinator,
          is_demo: Boolean(user.isDemo),
        }),
      });
      notify('ok', `Incident ${res.incident.id} submitted (${res.incident.status}).`);
      setReportForm((f) => ({ ...f, title: '', description: '', affected_estimate: '' }));
      setSelectedIncidentId(res.incident.id);
      await loadAllData();
      setActiveTab('overview');
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Incident submission failed.');
    }
  }

  // Route Evaluation & Hazard Creation
  const [hazardForm, setHazardForm] = useState({
    title: '',
    hazardType: 'FLOODED_ROAD',
    latitude: '17.382',
    longitude: '78.482',
  });

  async function handleEvaluateRoute(incident: Incident) {
    try {
      const route = await apiRequest<RouteAgentOutput>('/agents/route', {
        method: 'POST',
        body: JSON.stringify({
          incidentId: incident.id,
          destination: incident.locationName,
          destinationCoords: { lat: incident.latitude, lng: incident.longitude },
          isDemo: incident.isDemo,
        }),
      });
      setActiveRoute(route);
      notify('ok', `Route evaluated: ${route.route_status} (${route.distance_km} km)`);
      await loadAllData();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Route evaluation failed.');
    }
  }

  async function handleAddHazard(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiRequest('/routes/hazards', {
        method: 'POST',
        body: JSON.stringify({
          ...hazardForm,
          latitude: Number(hazardForm.latitude),
          longitude: Number(hazardForm.longitude),
          isDemo: Boolean(user.isDemo),
        }),
      });
      setHazardForm((h) => ({ ...h, title: '' }));
      notify('ok', 'Road hazard added to active routing safety checks.');
      await loadAllData();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Failed to add hazard.');
    }
  }

  // AI Coordinator Trigger & Approval Review
  const [reviewReason, setReviewReason] = useState('Verified terrain & fleet readiness.');
  const [runningCoord, setRunningCoord] = useState(false);

  async function handleRunCoordinator(incidentId: string) {
    setRunningCoord(true);
    try {
      const res = await apiRequest<{ approval: ApprovalRecord }>('/agents/coordinator', {
        method: 'POST',
        body: JSON.stringify({ incidentId }),
      });
      notify(
        'ok',
        `AI Coordinator completed 5-agent synthesis. Approval ${res.approval.id} queued for Admin review.`
      );
      await loadAllData();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Coordinator failed.');
    } finally {
      setRunningCoord(false);
    }
  }

  async function handleApprovalDecision(approvalId: string, decision: 'APPROVED' | 'REJECTED') {
    try {
      await apiRequest(`/approvals/${approvalId}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision, reason: reviewReason }),
      });
      notify('ok', `Approval ${approvalId} marked ${decision}.`);
      await loadAllData();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Approval review failed.');
    }
  }

  // Supply Management
  const [newResource, setNewResource] = useState({
    resourceName: '',
    category: 'Medical',
    quantity: '100',
    unit: 'kits',
    minThreshold: '40',
    storageLocation: 'Central Emergency Dispatch Hub',
  });

  async function handleAddResource(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiRequest('/resources', {
        method: 'POST',
        body: JSON.stringify({
          ...newResource,
          quantity: Number(newResource.quantity),
          minThreshold: Number(newResource.minThreshold),
        }),
      });
      setNewResource((r) => ({ ...r, resourceName: '' }));
      notify('ok', 'Relief resource added to inventory.');
      await loadAllData();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Failed to add resource.');
    }
  }

  async function handleAdjustStock(id: string, nextQty: number) {
    try {
      await apiRequest(`/resources/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          quantity: Math.max(0, nextQty),
          reason: `Updated by ${user.role}`,
        }),
      });
      await loadAllData();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Inventory update failed.');
    }
  }

  // Vehicle Actions
  async function handleVehicleProgress(id: string, action: 'EN_ROUTE' | 'DELIVERED') {
    try {
      await apiRequest(`/vehicles/${id}/dispatch`, {
        method: 'PATCH',
        body: JSON.stringify({ action }),
      });
      notify('ok', `Vehicle ${id} updated to ${action}.`);
      await loadAllData();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Vehicle update failed.');
    }
  }

  // AI Assistant State
  const [assistantQuery, setAssistantQuery] = useState('');
  const [assistantHistory, setAssistantHistory] = useState<
    Array<{ q: string; a: string; usedGemini: boolean; notice: string }>
  >([]);
  const [assistantLoading, setAssistantLoading] = useState(false);

  async function handleAskAssistant(promptText?: string) {
    const q = (promptText ?? assistantQuery).trim();
    if (!q) return;
    setAssistantLoading(true);
    if (!promptText) setAssistantQuery('');
    try {
      const res = await apiRequest<{
        answer: string;
        usedGemini: boolean;
        groundingNotice: string;
      }>('/assistant', {
        method: 'POST',
        body: JSON.stringify({ question: q }),
      });
      setAssistantHistory((prev) => [
        ...prev,
        { q, a: res.answer, usedGemini: res.usedGemini, notice: res.groundingNotice },
      ]);
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Assistant request failed.');
    } finally {
      setAssistantLoading(false);
    }
  }

  // Demo Scenario Runners
  async function handleRunDemoScenario(scenarioId: string) {
    try {
      await apiRequest(`/demo/scenario/${scenarioId}`, { method: 'POST' });
      notify('ok', `Demo scenario "${scenarioId}" executed. Inspect incidents, agents, and approvals.`);
      await loadAllData();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Demo scenario failed.');
    }
  }

  async function handleResetDemo() {
    try {
      await apiRequest('/demo/reset', { method: 'POST' });
      setActiveRoute(null);
      notify('ok', 'Demo state restored to baseline.');
      await loadAllData();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Demo reset failed.');
    }
  }

  const unreadCount = notifications.filter((n) => !n.readStatus).length;
  const rainReadings = sensors.filter((s) => s.sensorType === 'RAIN_GAUGE' && s.validationStatus === 'VALID');
  const waterReadings = sensors.filter((s) => s.sensorType === 'WATER_LEVEL' && s.validationStatus === 'VALID');

  const severityColor = (sev: SeverityLevel | string) => {
    if (sev === 'CRITICAL') return 'text-[var(--red)]';
    if (sev === 'HIGH') return 'text-[var(--orange)]';
    if (sev === 'MODERATE') return 'text-[#fbbf24]';
    return 'text-[var(--teal)]';
  };

  return (
    <div className="flex min-h-screen bg-[var(--bg)] text-[var(--text)]">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-[var(--border)] bg-[var(--surface)] lg:flex">
        <div className="border-b border-[var(--border)] px-5 py-4">
          <button
            type="button"
            onClick={onBackToLanding}
            className="font-display text-xl font-bold tracking-tight text-[var(--text)] cursor-pointer"
          >
            Let-<span className="text-[var(--teal)]">resQ</span>
          </button>
          <p className="mt-1 text-xs text-[var(--muted)]">
            {user.isDemo ? 'DEMO WORKSPACE MODE' : 'COMMAND WORKSPACE'}
          </p>
        </div>

        <nav aria-label="Workspace views" className="flex-1 space-y-1 p-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[var(--teal)]/15 text-[var(--teal)]'
                    : 'text-[var(--muted)] hover:bg-white/5 hover:text-[var(--text)]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-[var(--border)] p-4 text-xs">
          <p className="font-semibold text-[var(--text)] truncate">{user.name}</p>
          <p className="text-[var(--teal)] font-mono-tabular">{user.role}</p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={onBackToLanding}
              className="flex-1 rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-center text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
            >
              Landing
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center justify-center gap-1 rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-[var(--red)] hover:bg-[var(--red)]/10 cursor-pointer"
              aria-label="Sign out"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Sidebar Overlay */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/60" onClick={() => setSidebarOpen(false)} />
          <aside className="relative z-10 flex w-64 flex-col border-r border-[var(--border)] bg-[var(--surface)]">
            <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
              <span className="font-display text-lg font-bold">
                Let-<span className="text-[var(--teal)]">resQ</span>
              </span>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                aria-label="Close navigation drawer"
                className="p-1 text-[var(--muted)] cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 p-3">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setSidebarOpen(false);
                    }}
                    className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium cursor-pointer ${
                      activeTab === item.id
                        ? 'bg-[var(--teal)]/15 text-[var(--teal)]'
                        : 'text-[var(--muted)]'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="border-t border-[var(--border)] p-4 text-xs">
              <button
                type="button"
                onClick={onSignOut}
                className="w-full rounded-lg border border-[var(--border)] py-2 text-[var(--red)] cursor-pointer"
              >
                Sign Out ({user.role})
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Workspace Header */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-[var(--border)] bg-[var(--bg)]/95 px-4 py-3 backdrop-blur-md sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open menu"
              className="rounded-lg border border-[var(--border)] p-2 text-[var(--text)] lg:hidden cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div>
              <h1 className="font-display text-lg font-bold text-[var(--text)]">
                {NAV_ITEMS.find((n) => n.id === activeTab)?.label}
              </h1>
              <p className="text-xs text-[var(--muted)]">
                {user.isDemo ? 'Demo Mode Active · Clearly labeled sample data' : 'Operational Mode'} ·{' '}
                <span className="text-[var(--teal)]">{user.role}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => void loadAllData()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            <button
              type="button"
              onClick={() => setNotifOpen((v) => !v)}
              aria-label="Open notifications"
              className="relative inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--text)] hover:border-[var(--teal)]/40 cursor-pointer"
            >
              <Bell className="h-3.5 w-3.5 text-[var(--teal)]" aria-hidden="true" />
              <span className="font-mono-tabular">{unreadCount}</span>
            </button>
          </div>
        </header>

        {bannerMessage && (
          <div
            role="status"
            className={`mx-4 mt-4 flex items-center justify-between rounded-xl border px-4 py-3 text-xs sm:mx-6 ${
              bannerMessage.type === 'err'
                ? 'border-[var(--red)]/40 bg-[var(--red)]/10 text-[var(--red)]'
                : 'border-[var(--teal)]/40 bg-[var(--teal)]/10 text-[var(--teal)]'
            }`}
          >
            <span>{bannerMessage.text}</span>
            <button
              type="button"
              onClick={() => setBannerMessage(null)}
              aria-label="Dismiss notification"
              className="ml-4 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6">
          {loading ? (
            <div className="py-16 text-center text-sm text-[var(--muted)]">
              Loading command workspace telemetry...
            </div>
          ) : (
            <>
              {/* 1. OVERVIEW */}
              {activeTab === 'overview' && summary && (
                <div className="space-y-6">
                  <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    <div className="resq-card rounded-xl p-5">
                      <p className="text-xs text-[var(--muted)]">Active Incidents</p>
                      <p className="mt-2 font-mono-tabular text-3xl font-bold text-[var(--text)]">
                        {summary.metrics.activeIncidents}
                      </p>
                      <p className="mt-1 text-xs text-[var(--orange)]">
                        {summary.metrics.pendingVerification} pending verification
                      </p>
                    </div>
                    <div className="resq-card rounded-xl p-5">
                      <p className="text-xs text-[var(--muted)]">Available Fleet Units</p>
                      <p className="mt-2 font-mono-tabular text-3xl font-bold text-[var(--teal)]">
                        {summary.metrics.availableVehicles} / {summary.metrics.totalVehicles}
                      </p>
                      <p className="mt-1 text-xs text-[var(--muted)]">Ready for approved dispatch</p>
                    </div>
                    <div className="resq-card rounded-xl p-5">
                      <p className="text-xs text-[var(--muted)]">Unreserved Relief Units</p>
                      <p className="mt-2 font-mono-tabular text-3xl font-bold text-[var(--text)]">
                        {summary.metrics.totalResourceUnits}
                      </p>
                      <p className="mt-1 text-xs text-[var(--orange)]">
                        {summary.metrics.lowStockCount} item(s) near threshold
                      </p>
                    </div>
                    <div className="resq-card rounded-xl p-5">
                      <p className="text-xs text-[var(--muted)]">Pending Human Approvals</p>
                      <p className="mt-2 font-mono-tabular text-3xl font-bold text-[var(--red)]">
                        {summary.metrics.pendingApprovals}
                      </p>
                      <p className="mt-1 text-xs text-[var(--muted)]">
                        {summary.metrics.completedOperations} completed operation(s)
                      </p>
                    </div>
                  </div>

                  {/* Active Incidents & Coordinator Trigger */}
                  <div className="resq-card rounded-xl p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-4">
                      <div>
                        <h2 className="font-display text-lg font-semibold">
                          Tracked Incidents &amp; Prioritization
                        </h2>
                        <p className="text-xs text-[var(--muted)]">
                          Decision-support priority scores explain severity, urgency, impact, and missing data.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab('report')}
                        className="rounded-lg bg-[var(--teal)] px-3.5 py-2 text-xs font-semibold text-[#061017] cursor-pointer"
                      >
                        + Report Incident
                      </button>
                    </div>

                    <div className="mt-4 divide-y divide-[var(--border)]">
                      {incidents.map((inc) => (
                        <div key={inc.id} className="py-4 first:pt-0 last:pb-0">
                          <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-2 text-xs">
                                <span className="font-mono-tabular font-semibold text-[var(--teal)]">
                                  {inc.id}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className={`font-semibold ${severityColor(inc.severity)}`}>
                                  {inc.severity}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="text-[var(--muted)]">
                                  Score {inc.priorityScore}/100 ({(inc.confidence * 100).toFixed(0)}% conf)
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono-tabular text-[var(--text)]">{inc.status}</span>
                              </div>
                              <h3 className="font-display text-base font-semibold">{inc.title}</h3>
                              <p className="text-xs text-[var(--muted)]">{inc.description}</p>
                              <p className="text-xs text-[var(--muted)]">
                                {inc.priorityBreakdown.explanation}
                              </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedIncidentId(inc.id);
                                  void handleEvaluateRoute(inc);
                                  setActiveTab('map');
                                }}
                                className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-medium hover:border-[var(--teal)]/40 cursor-pointer"
                              >
                                Check Safe Route
                              </button>
                              {canRespond && inc.status !== IncidentStatus.RESOLVED && (
                                <button
                                  type="button"
                                  disabled={runningCoord}
                                  onClick={() => void handleRunCoordinator(inc.id)}
                                  className="rounded-lg bg-[var(--teal)] px-3 py-1.5 text-xs font-semibold text-[#061017] hover:bg-[var(--teal-dark)] hover:text-white disabled:opacity-50 cursor-pointer"
                                >
                                  Run AI Coordinator
                                </button>
                              )}
                              {canRespond && inc.status !== IncidentStatus.RESOLVED && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await apiRequest(`/incidents/${inc.id}/status`, {
                                      method: 'PATCH',
                                      body: JSON.stringify({ status: IncidentStatus.RESOLVED }),
                                    });
                                    notify('ok', `${inc.id} resolved and assigned fleet returned to standby.`);
                                    await loadAllData();
                                  }}
                                  className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--teal)] hover:bg-[var(--teal)]/10 cursor-pointer"
                                >
                                  Resolve
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Agent Status Strip */}
                  <div className="grid gap-4 md:grid-cols-5">
                    {agents.map((ag) => (
                      <div key={ag.agentName} className="resq-card rounded-xl p-4">
                        <p className="text-xs font-medium text-[var(--teal)]">{ag.status}</p>
                        <h3 className="mt-1 font-display text-sm font-semibold">{ag.displayName}</h3>
                        <p className="mt-1.5 line-clamp-2 text-xs text-[var(--muted)]">{ag.latestTask}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 2. MONITORING & SENSORS */}
              {activeTab === 'monitoring' && (
                <div className="space-y-6">
                  <div className="grid gap-6 lg:grid-cols-2">
                    <SensorTrendChart
                      title="Rain Gauge Telemetry"
                      unit="mm"
                      readings={rainReadings}
                      warningThreshold={25}
                      criticalThreshold={85}
                      accentColor="#46e0bd"
                    />
                    <SensorTrendChart
                      title="Water Stream Level"
                      unit="m"
                      readings={waterReadings}
                      warningThreshold={2.8}
                      criticalThreshold={4.2}
                      accentColor="#ffad75"
                    />
                  </div>

                  <div className="grid gap-6 lg:grid-cols-12">
                    {/* Weather & Manual Entry */}
                    <div className="space-y-6 lg:col-span-5">
                      {weather && (
                        <div className="resq-card rounded-xl p-5">
                          <div className="flex items-center justify-between">
                            <div>
                              <p className="text-xs text-[var(--orange)]">{weather.source}</p>
                              <h3 className="mt-1 font-display text-lg font-semibold">
                                {weather.location}
                              </h3>
                            </div>
                            <button
                              type="button"
                              onClick={async () => {
                                const r = await apiRequest<{ current: WeatherRecord }>('/weather/refresh', {
                                  method: 'POST',
                                  body: JSON.stringify({
                                    location: weather.location,
                                    lat: weather.latitude,
                                    lng: weather.longitude,
                                  }),
                                });
                                setWeather(r.current);
                                notify('ok', `Weather refreshed (${r.current.source}).`);
                              }}
                              className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-medium hover:border-[var(--teal)]/40 cursor-pointer"
                            >
                              Sync Feed
                            </button>
                          </div>
                          <div className="mt-4 grid grid-cols-3 gap-3 text-center">
                            <div className="rounded-lg bg-[var(--surface2)] p-3">
                              <p className="text-xs text-[var(--muted)]">Rainfall</p>
                              <p className="mt-1 font-mono-tabular text-lg font-bold">{weather.rainfallMm} mm</p>
                            </div>
                            <div className="rounded-lg bg-[var(--surface2)] p-3">
                              <p className="text-xs text-[var(--muted)]">Temp</p>
                              <p className="mt-1 font-mono-tabular text-lg font-bold">{weather.temperatureC}°C</p>
                            </div>
                            <div className="rounded-lg bg-[var(--surface2)] p-3">
                              <p className="text-xs text-[var(--muted)]">Wind</p>
                              <p className="mt-1 font-mono-tabular text-lg font-bold">{weather.windKph} km/h</p>
                            </div>
                          </div>
                          <p className="mt-3 text-xs text-[var(--muted)]">
                            Condition: {weather.weatherCondition} · Updated{' '}
                            {new Date(weather.timestamp).toLocaleTimeString()}
                          </p>
                        </div>
                      )}

                      <form onSubmit={handleManualSensorSubmit} className="resq-card rounded-xl p-5 space-y-4">
                        <div>
                          <h3 className="font-display text-base font-semibold">
                            Manual / HTTP Sensor Ingestion Fallback
                          </h3>
                          <p className="mt-1 text-xs text-[var(--muted)]">
                            Enter field gauge measurements directly when physical IoT hardware is offline.
                          </p>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label htmlFor="sen-id" className="block text-xs text-[var(--muted)]">
                              Sensor ID
                            </label>
                            <input
                              id="sen-id"
                              required
                              value={sensorForm.sensor_id}
                              onChange={(e) => setSensorForm({ ...sensorForm, sensor_id: e.target.value })}
                              className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-2 text-xs"
                            />
                          </div>
                          <div>
                            <label htmlFor="sen-type" className="block text-xs text-[var(--muted)]">
                              Sensor Type
                            </label>
                            <select
                              id="sen-type"
                              value={sensorForm.sensor_type}
                              onChange={(e) => {
                                const t = e.target.value as 'RAIN_GAUGE' | 'WATER_LEVEL';
                                setSensorForm({
                                  ...sensorForm,
                                  sensor_type: t,
                                  unit: t === 'RAIN_GAUGE' ? 'mm' : 'm',
                                });
                              }}
                              className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-2 text-xs"
                            >
                              <option value="WATER_LEVEL">WATER_LEVEL</option>
                              <option value="RAIN_GAUGE">RAIN_GAUGE</option>
                            </select>
                          </div>
                          <div>
                            <label htmlFor="sen-val" className="block text-xs text-[var(--muted)]">
                              Measured Value
                            </label>
                            <input
                              id="sen-val"
                              type="number"
                              step="0.01"
                              required
                              value={sensorForm.value}
                              onChange={(e) => setSensorForm({ ...sensorForm, value: e.target.value })}
                              className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-2 text-xs"
                            />
                          </div>
                          <div>
                            <label htmlFor="sen-unit" className="block text-xs text-[var(--muted)]">
                              Unit
                            </label>
                            <input
                              id="sen-unit"
                              required
                              value={sensorForm.unit}
                              onChange={(e) => setSensorForm({ ...sensorForm, unit: e.target.value })}
                              className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-2 text-xs"
                            />
                          </div>
                        </div>
                        <button
                          type="submit"
                          className="w-full rounded-lg bg-[var(--teal)] px-4 py-2 text-xs font-semibold text-[#061017] cursor-pointer"
                        >
                          Validate &amp; Run Detection Engine
                        </button>
                      </form>
                    </div>

                    {/* Sensor Log Table */}
                    <div className="resq-card rounded-xl p-5 lg:col-span-7">
                      <h3 className="font-display text-base font-semibold">Recent Sensor Telemetry</h3>
                      <div className="mt-4 overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="border-b border-[var(--border)] text-[var(--muted)]">
                              <th className="pb-2 pr-3">Sensor</th>
                              <th className="pb-2 pr-3">Type</th>
                              <th className="pb-2 pr-3 text-right">Value</th>
                              <th className="pb-2 pr-3">Status</th>
                              <th className="pb-2">Validation</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--border)]">
                            {sensors.slice(0, 14).map((s) => (
                              <tr key={s.id}>
                                <td className="py-2.5 pr-3 font-mono-tabular font-medium">
                                  {s.sensorId} {s.isDemo ? '(DEMO)' : ''}
                                </td>
                                <td className="py-2.5 pr-3 text-[var(--muted)]">{s.sensorType}</td>
                                <td className="py-2.5 pr-3 text-right font-mono-tabular font-semibold">
                                  {s.value} {s.unit}
                                </td>
                                <td className="py-2.5 pr-3">{s.sensorStatus}</td>
                                <td
                                  className={`py-2.5 ${
                                    s.validationStatus === 'VALID'
                                      ? 'text-[var(--teal)]'
                                      : 'text-[var(--red)]'
                                  }`}
                                >
                                  {s.validationStatus}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* 3. MAP & SAFE ROUTES */}
              {activeTab === 'map' && (
                <div className="grid gap-6 lg:grid-cols-12">
                  <div className="resq-card rounded-xl p-5 lg:col-span-8">
                    <EmergencyMap
                      incidents={incidents}
                      hazards={hazards}
                      vehicles={vehicles}
                      rescueBases={summary?.rescueBases ?? []}
                      activeRoute={activeRoute}
                      quotaExceeded={quotaExceeded}
                      onSelectIncident={(inc) => setSelectedIncidentId(inc.id)}
                    />
                  </div>

                  <div className="space-y-5 lg:col-span-4">
                    <div className="resq-card rounded-xl p-5 space-y-3">
                      <div className="flex items-center gap-2">
                        <Compass className="h-4 w-4 text-[var(--teal)]" aria-hidden="true" />
                        <h3 className="font-display text-base font-semibold">Route Agent Verification</h3>
                      </div>
                      <label htmlFor="route-inc-select" className="block text-xs text-[var(--muted)]">
                        Target Incident
                      </label>
                      <select
                        id="route-inc-select"
                        value={selectedIncidentId}
                        onChange={(e) => setSelectedIncidentId(e.target.value)}
                        className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-2 text-xs"
                      >
                        {incidents.map((inc) => (
                          <option key={inc.id} value={inc.id}>
                            {inc.id} — {inc.locationName}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          const target = incidents.find((i) => i.id === selectedIncidentId);
                          if (target) void handleEvaluateRoute(target);
                        }}
                        className="w-full rounded-lg bg-[var(--teal)] px-4 py-2 text-xs font-semibold text-[#061017] cursor-pointer"
                      >
                        Evaluate Corridor Hazards
                      </button>

                      {activeRoute && (
                        <div className="mt-3 rounded-lg border border-[var(--border)] bg-[var(--surface2)] p-3.5 text-xs space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-[var(--orange)]">
                              {activeRoute.route_status}
                            </span>
                            <span className="font-mono-tabular">
                              {activeRoute.distance_km} km · ~{activeRoute.estimated_minutes} min
                            </span>
                          </div>
                          <p className="text-[var(--muted)]">{activeRoute.safety_note}</p>
                          {activeRoute.hazards.length > 0 && (
                            <ul className="list-disc pl-4 text-[var(--red)]">
                              {activeRoute.hazards.map((h) => (
                                <li key={h.id}>
                                  {h.title} ({h.distanceToPathKm} km from path)
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </div>

                    {canRespond && (
                      <form onSubmit={handleAddHazard} className="resq-card rounded-xl p-5 space-y-3">
                        <h3 className="font-display text-base font-semibold">Report Road Hazard</h3>
                        <input
                          required
                          placeholder="Road / Bridge hazard title"
                          value={hazardForm.title}
                          onChange={(e) => setHazardForm({ ...hazardForm, title: e.target.value })}
                          className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-2 text-xs"
                        />
                        <select
                          value={hazardForm.hazardType}
                          onChange={(e) => setHazardForm({ ...hazardForm, hazardType: e.target.value })}
                          className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-2 text-xs"
                        >
                          <option value="FLOODED_ROAD">FLOODED_ROAD</option>
                          <option value="ROAD_CLOSURE">ROAD_CLOSURE</option>
                          <option value="BRIDGE_DAMAGE">BRIDGE_DAMAGE</option>
                        </select>
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="number"
                            step="0.0001"
                            value={hazardForm.latitude}
                            onChange={(e) => setHazardForm({ ...hazardForm, latitude: e.target.value })}
                            className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-2 text-xs"
                          />
                          <input
                            type="number"
                            step="0.0001"
                            value={hazardForm.longitude}
                            onChange={(e) => setHazardForm({ ...hazardForm, longitude: e.target.value })}
                            className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-2 text-xs"
                          />
                        </div>
                        <button
                          type="submit"
                          className="w-full rounded-lg border border-[var(--orange)]/50 px-4 py-2 text-xs font-semibold text-[var(--orange)] hover:bg-[var(--orange)]/10 cursor-pointer"
                        >
                          Flag Active Hazard
                        </button>
                      </form>
                    )}
                  </div>
                </div>
              )}

              {/* 4. AI AGENTS & HUMAN APPROVAL GATE */}
              {activeTab === 'agents' && (
                <div className="space-y-6">
                  <div className="resq-card flex flex-wrap items-center justify-between gap-4 rounded-xl p-5">
                    <div>
                      <h2 className="font-display text-lg font-semibold">
                        Multi-Agent Orchestration Console
                      </h2>
                      <p className="text-xs text-[var(--muted)]">
                        Trigger the AI Coordinator to run all 4 specialist agents and queue an explainable response plan.
                      </p>
                    </div>
                    {canRespond ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          aria-label="Select incident for orchestration"
                          value={selectedIncidentId}
                          onChange={(e) => setSelectedIncidentId(e.target.value)}
                          className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-2 text-xs"
                        >
                          {incidents.map((inc) => (
                            <option key={inc.id} value={inc.id}>
                              {inc.id} — {inc.severity}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={runningCoord || !selectedIncidentId}
                          onClick={() => void handleRunCoordinator(selectedIncidentId)}
                          className="rounded-lg bg-[var(--teal)] px-4 py-2 text-xs font-semibold text-[#061017] disabled:opacity-50 cursor-pointer"
                        >
                          {runningCoord ? 'Orchestrating...' : 'Execute Coordinator'}
                        </button>
                      </div>
                    ) : (
                      <span className="text-xs text-[var(--orange)]">
                        Read-only for PUBLIC_USER. Switch to RESPONDER or ADMIN to orchestrate.
                      </span>
                    )}
                  </div>

                  {/* Five Agent Live Cards */}
                  <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
                    {agents.map((ag) => (
                      <div key={ag.agentName} className="resq-card flex flex-col justify-between rounded-xl p-4">
                        <div>
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-[var(--teal)]">{ag.status}</span>
                            <span className="font-mono-tabular text-[var(--muted)]">{ag.executionTimeMs} ms</span>
                          </div>
                          <h3 className="mt-2 font-display text-base font-semibold">{ag.displayName}</h3>
                          <p className="mt-1 text-xs text-[var(--muted)]">{ag.purpose}</p>
                          <p className="mt-3 text-xs text-[var(--text)]">Task: {ag.latestTask}</p>
                        </div>
                        <details className="mt-3 border-t border-[var(--border)] pt-2 text-xs">
                          <summary className="cursor-pointer text-[var(--teal)]">Inspect Output JSON</summary>
                          <pre className="mt-2 max-h-40 overflow-auto rounded bg-[#071118] p-2 font-mono-tabular text-[11px] text-[var(--muted)]">
                            {JSON.stringify(ag.latestOutput, null, 2)}
                          </pre>
                        </details>
                      </div>
                    ))}
                  </div>

                  {/* Human Approval Queue */}
                  <div className="resq-card rounded-xl p-5">
                    <div className="flex items-center justify-between border-b border-[var(--border)] pb-4">
                      <div>
                        <h3 className="font-display text-lg font-semibold">Human Approval Gate</h3>
                        <p className="text-xs text-[var(--muted)]">
                          Only authorized ADMIN operators can approve supply reservations and vehicle dispatch.
                        </p>
                      </div>
                      <Shield className="h-5 w-5 text-[var(--teal)]" aria-hidden="true" />
                    </div>

                    {!canRespond ? (
                      <p className="mt-4 text-xs text-[var(--muted)]">
                        Approval records are restricted to Responder, Logistics Manager, and Admin roles.
                      </p>
                    ) : approvals.length === 0 ? (
                      <p className="mt-4 text-xs text-[var(--muted)]">
                        No approval requests queued yet. Run the AI Coordinator on an incident to generate a response plan.
                      </p>
                    ) : (
                      <div className="mt-4 space-y-4">
                        {approvals.map((apr) => (
                          <div
                            key={apr.id}
                            className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-4 space-y-3"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span className="font-mono-tabular font-semibold text-[var(--teal)]">
                                {apr.id} · {apr.incidentId} {apr.isDemo ? '· DEMO' : ''}
                              </span>
                              <span
                                className={`font-semibold ${
                                  apr.approvalStatus === ApprovalStatus.APPROVED
                                    ? 'text-[var(--teal)]'
                                    : apr.approvalStatus === ApprovalStatus.REJECTED
                                      ? 'text-[var(--red)]'
                                      : 'text-[var(--orange)]'
                                }`}
                              >
                                {apr.approvalStatus}
                              </span>
                            </div>

                            <p className="text-sm font-semibold text-[var(--text)]">{apr.proposedAction}</p>
                            <p className="text-xs text-[var(--muted)]">{apr.plan.humanSummary}</p>

                            <div className="grid gap-3 text-xs sm:grid-cols-3">
                              <div>
                                <span className="text-[var(--muted)]">Weather Risk:</span>{' '}
                                <span className="font-semibold">{apr.plan.weatherSummary.risk_level}</span>
                              </div>
                              <div>
                                <span className="text-[var(--muted)]">Route Status:</span>{' '}
                                <span className="font-semibold text-[var(--orange)]">
                                  {apr.plan.routeAssessment.route_status}
                                </span>
                              </div>
                              <div>
                                <span className="text-[var(--muted)]">Vehicle:</span>{' '}
                                <span className="font-semibold">{apr.plan.vehicleAssessment.callsign}</span>
                              </div>
                            </div>

                            {apr.approvalStatus === ApprovalStatus.PENDING && (
                              <div className="flex flex-wrap items-center gap-3 border-t border-[var(--border)] pt-3">
                                {isAdmin ? (
                                  <>
                                    <input
                                      type="text"
                                      value={reviewReason}
                                      onChange={(e) => setReviewReason(e.target.value)}
                                      placeholder="Review note / authorization reason"
                                      className="flex-1 min-w-[200px] rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-xs"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => void handleApprovalDecision(apr.id, 'APPROVED')}
                                      className="rounded-lg bg-[var(--teal)] px-4 py-1.5 text-xs font-semibold text-[#061017] cursor-pointer"
                                    >
                                      Approve &amp; Dispatch
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => void handleApprovalDecision(apr.id, 'REJECTED')}
                                      className="rounded-lg border border-[var(--red)]/50 px-4 py-1.5 text-xs font-semibold text-[var(--red)] cursor-pointer"
                                    >
                                      Reject
                                    </button>
                                  </>
                                ) : (
                                  <span className="text-xs text-[var(--orange)]">
                                    Awaiting ADMIN signature (current role: {user.role}).
                                  </span>
                                )}
                              </div>
                            )}
                            {apr.reviewedBy && (
                              <p className="text-xs text-[var(--muted)]">
                                Reviewed by {apr.reviewedBy}: {apr.reviewReason}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* 5. RELIEF SUPPLIES */}
              {activeTab === 'supplies' && (
                <div className="grid gap-6 lg:grid-cols-12">
                  <div className="resq-card rounded-xl p-5 lg:col-span-8">
                    <h2 className="font-display text-lg font-semibold">Relief Supply Inventory</h2>
                    <p className="mt-1 text-xs text-[var(--muted)]">
                      Tracks total stock, reserved allocations, and unreserved availability.
                    </p>
                    <div className="mt-4 overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-[var(--border)] text-[var(--muted)]">
                            <th className="pb-2 pr-3">Resource</th>
                            <th className="pb-2 pr-3">Location</th>
                            <th className="pb-2 pr-3 text-right">Available</th>
                            <th className="pb-2 pr-3 text-right">Reserved</th>
                            <th className="pb-2 pr-3">Status</th>
                            {canManageSupplies && <th className="pb-2 text-right">Adjust</th>}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border)]">
                          {resources.map((r) => {
                            const unreserved = Math.max(0, r.quantity - r.reservedQuantity);
                            const low = unreserved <= r.minThreshold;
                            return (
                              <tr key={r.id}>
                                <td className="py-3 pr-3 font-medium">
                                  {r.resourceName} {r.isDemo ? '(DEMO)' : ''}
                                </td>
                                <td className="py-3 pr-3 text-[var(--muted)]">{r.storageLocation}</td>
                                <td className="py-3 pr-3 text-right font-mono-tabular font-semibold">
                                  {unreserved} {r.unit}
                                </td>
                                <td className="py-3 pr-3 text-right font-mono-tabular text-[var(--muted)]">
                                  {r.reservedQuantity} {r.unit}
                                </td>
                                <td className={`py-3 pr-3 font-semibold ${low ? 'text-[var(--orange)]' : 'text-[var(--teal)]'}`}>
                                  {low ? 'LOW STOCK' : 'AVAILABLE'}
                                </td>
                                {canManageSupplies && (
                                  <td className="py-3 text-right">
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => void handleAdjustStock(r.id, r.quantity - 25)}
                                        className="rounded border border-[var(--border)] px-2 py-1 hover:bg-white/5 cursor-pointer"
                                      >
                                        -25
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => void handleAdjustStock(r.id, r.quantity + 50)}
                                        className="rounded border border-[var(--border)] px-2 py-1 text-[var(--teal)] hover:bg-white/5 cursor-pointer"
                                      >
                                        +50
                                      </button>
                                    </div>
                                  </td>
                                )}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div className="resq-card rounded-xl p-5 lg:col-span-4">
                    <h3 className="font-display text-base font-semibold">Add Supply Resource</h3>
                    {canManageSupplies ? (
                      <form onSubmit={handleAddResource} className="mt-4 space-y-3">
                        <input
                          required
                          placeholder="Resource name (e.g. Solar Lanterns)"
                          value={newResource.resourceName}
                          onChange={(e) => setNewResource({ ...newResource, resourceName: e.target.value })}
                          className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-2 text-xs"
                        />
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="number"
                            required
                            placeholder="Qty"
                            value={newResource.quantity}
                            onChange={(e) => setNewResource({ ...newResource, quantity: e.target.value })}
                            className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-2 text-xs"
                          />
                          <input
                            required
                            placeholder="Unit"
                            value={newResource.unit}
                            onChange={(e) => setNewResource({ ...newResource, unit: e.target.value })}
                            className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-2 text-xs"
                          />
                        </div>
                        <input
                          required
                          placeholder="Storage Depot"
                          value={newResource.storageLocation}
                          onChange={(e) => setNewResource({ ...newResource, storageLocation: e.target.value })}
                          className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-2 text-xs"
                        />
                        <button
                          type="submit"
                          className="w-full rounded-lg bg-[var(--teal)] px-4 py-2 text-xs font-semibold text-[#061017] cursor-pointer"
                        >
                          Register Inventory Stock
                        </button>
                      </form>
                    ) : (
                      <p className="mt-3 text-xs text-[var(--muted)]">
                        Inventory mutations require LOGISTICS_MANAGER or ADMIN role.
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* 6. EMERGENCY FLEET */}
              {activeTab === 'vehicles' && (
                <div className="resq-card rounded-xl p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-4">
                    <div>
                      <h2 className="font-display text-lg font-semibold">Emergency Fleet Coordination</h2>
                      <p className="text-xs text-[var(--muted)]">
                        New vehicle assignments are locked behind Administrator Approval to prevent double allocation.
                      </p>
                    </div>
                  </div>
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--border)] text-[var(--muted)]">
                          <th className="pb-2 pr-3">Callsign</th>
                          <th className="pb-2 pr-3">Type</th>
                          <th className="pb-2 pr-3 text-right">Capacity</th>
                          <th className="pb-2 pr-3">Availability</th>
                          <th className="pb-2 pr-3">Incident</th>
                          <th className="pb-2 pr-3">Location Source</th>
                          <th className="pb-2 pr-3">Delivery Status</th>
                          {canRespond && <th className="pb-2 text-right">Operations</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border)]">
                        {vehicles.map((v) => (
                          <tr key={v.id}>
                            <td className="py-3 pr-3 font-mono-tabular font-semibold">{v.callsign}</td>
                            <td className="py-3 pr-3">{v.vehicleType}</td>
                            <td className="py-3 pr-3 text-right font-mono-tabular">
                              {v.capacity} {v.capacityUnit}
                            </td>
                            <td
                              className={`py-3 pr-3 font-semibold ${
                                v.availability === 'AVAILABLE' ? 'text-[var(--teal)]' : 'text-[var(--orange)]'
                              }`}
                            >
                              {v.availability}
                            </td>
                            <td className="py-3 pr-3 font-mono-tabular">{v.assignedIncidentId ?? '—'}</td>
                            <td className="py-3 pr-3 text-[var(--muted)]">{v.locationSource}</td>
                            <td className="py-3 pr-3 text-[var(--muted)]">{v.deliveryStatus}</td>
                            {canRespond && (
                              <td className="py-3 text-right">
                                {v.assignedIncidentId && (
                                  <div className="inline-flex gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => void handleVehicleProgress(v.id, 'EN_ROUTE')}
                                      className="rounded border border-[var(--border)] px-2 py-1 hover:bg-white/5 cursor-pointer"
                                    >
                                      En Route
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => void handleVehicleProgress(v.id, 'DELIVERED')}
                                      className="rounded border border-[var(--teal)]/40 px-2 py-1 text-[var(--teal)] hover:bg-[var(--teal)]/10 cursor-pointer"
                                    >
                                      Delivered
                                    </button>
                                  </div>
                                )}
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* 7. SUBMIT EMERGENCY REPORT */}
              {activeTab === 'report' && (
                <div className="mx-auto max-w-2xl">
                  <form onSubmit={handleReportSubmit} className="resq-card rounded-xl p-6 space-y-4">
                    <div>
                      <h2 className="font-display text-xl font-bold">Submit Emergency Incident Report</h2>
                      <p className="mt-1 text-xs text-[var(--muted)]">
                        Contact information is minimized and hidden from public user views.
                      </p>
                    </div>
                    <div>
                      <label htmlFor="rep-title" className="block text-xs text-[var(--muted)]">
                        Incident Title
                      </label>
                      <input
                        id="rep-title"
                        required
                        minLength={4}
                        value={reportForm.title}
                        onChange={(e) => setReportForm({ ...reportForm, title: e.target.value })}
                        placeholder="e.g. Severe waterlogging blocking main bridge approach"
                        className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3.5 py-2.5 text-sm"
                      />
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <label htmlFor="rep-type" className="block text-xs text-[var(--muted)]">
                          Incident Type
                        </label>
                        <select
                          id="rep-type"
                          value={reportForm.incident_type}
                          onChange={(e) => setReportForm({ ...reportForm, incident_type: e.target.value })}
                          className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-2.5 text-sm"
                        >
                          <option value="FLOOD_REPORT">FLOOD_REPORT</option>
                          <option value="ROAD_BLOCKAGE">ROAD_BLOCKAGE</option>
                          <option value="MEDICAL_EMERGENCY">MEDICAL_EMERGENCY</option>
                          <option value="SUPPLY_NEED">SUPPLY_NEED</option>
                        </select>
                      </div>
                      <div>
                        <label htmlFor="rep-sev" className="block text-xs text-[var(--muted)]">
                          Estimated Severity
                        </label>
                        <select
                          id="rep-sev"
                          value={reportForm.severity}
                          onChange={(e) =>
                            setReportForm({ ...reportForm, severity: e.target.value as SeverityLevel })
                          }
                          className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-2.5 text-sm"
                        >
                          <option value={SeverityLevel.LOW}>LOW</option>
                          <option value={SeverityLevel.MODERATE}>MODERATE</option>
                          <option value={SeverityLevel.HIGH}>HIGH</option>
                          <option value={SeverityLevel.CRITICAL}>CRITICAL</option>
                        </select>
                      </div>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-3">
                      <div className="sm:col-span-1">
                        <label htmlFor="rep-loc" className="block text-xs text-[var(--muted)]">
                          Location Name
                        </label>
                        <input
                          id="rep-loc"
                          required
                          value={reportForm.location_name}
                          onChange={(e) => setReportForm({ ...reportForm, location_name: e.target.value })}
                          className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-2 text-xs"
                        />
                      </div>
                      <div>
                        <label htmlFor="rep-lat" className="block text-xs text-[var(--muted)]">
                          Latitude
                        </label>
                        <input
                          id="rep-lat"
                          type="number"
                          step="0.0001"
                          required
                          value={reportForm.latitude}
                          onChange={(e) => setReportForm({ ...reportForm, latitude: e.target.value })}
                          className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-2 text-xs"
                        />
                      </div>
                      <div>
                        <label htmlFor="rep-lng" className="block text-xs text-[var(--muted)]">
                          Longitude
                        </label>
                        <input
                          id="rep-lng"
                          type="number"
                          step="0.0001"
                          required
                          value={reportForm.longitude}
                          onChange={(e) => setReportForm({ ...reportForm, longitude: e.target.value })}
                          className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-2 text-xs"
                        />
                      </div>
                    </div>
                    <div>
                      <label htmlFor="rep-desc" className="block text-xs text-[var(--muted)]">
                        Situation Description
                      </label>
                      <textarea
                        id="rep-desc"
                        required
                        minLength={8}
                        rows={3}
                        value={reportForm.description}
                        onChange={(e) => setReportForm({ ...reportForm, description: e.target.value })}
                        placeholder="Describe water depth, blocked routes, or urgent relief needs..."
                        className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3.5 py-2.5 text-sm"
                      />
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <label htmlFor="rep-pop" className="block text-xs text-[var(--muted)]">
                          Estimated People Affected (optional)
                        </label>
                        <input
                          id="rep-pop"
                          type="number"
                          min={0}
                          value={reportForm.affected_estimate}
                          onChange={(e) =>
                            setReportForm({ ...reportForm, affected_estimate: e.target.value })
                          }
                          className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-2 text-xs"
                        />
                      </div>
                      <div>
                        <label htmlFor="rep-contact" className="block text-xs text-[var(--muted)]">
                          Protected Contact Info (optional)
                        </label>
                        <input
                          id="rep-contact"
                          value={reportForm.contact_info}
                          onChange={(e) => setReportForm({ ...reportForm, contact_info: e.target.value })}
                          placeholder="Masked from public view"
                          className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-2 text-xs"
                        />
                      </div>
                    </div>
                    <button
                      type="submit"
                      className="w-full rounded-lg bg-[var(--teal)] px-4 py-2.5 text-sm font-semibold text-[#061017] cursor-pointer"
                    >
                      Submit Validated Incident Report
                    </button>
                  </form>
                </div>
              )}

              {/* 8. AI ASSISTANT */}
              {activeTab === 'assistant' && (
                <div className="mx-auto max-w-4xl space-y-4">
                  <div className="resq-card rounded-xl p-5">
                    <h2 className="font-display text-lg font-semibold">
                      Emergency Intelligence AI Assistant
                    </h2>
                    <p className="mt-1 text-xs text-[var(--muted)]">
                      Powered by Google Gemini (with deterministic database fallback). Answers strictly from
                      authorized Let-resQ operational records and never invents live data.
                    </p>

                    <div className="mt-4 flex flex-wrap gap-2">
                      {[
                        'What is the current emergency situation?',
                        'Which incidents require immediate attention?',
                        'Are any resources running low?',
                        'Which vehicles are available?',
                        'Which routes have reported hazards?',
                      ].map((chip) => (
                        <button
                          key={chip}
                          type="button"
                          onClick={() => void handleAskAssistant(chip)}
                          className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-1.5 text-xs text-[var(--text)] hover:border-[var(--teal)]/40 cursor-pointer"
                        >
                          {chip}
                        </button>
                      ))}
                    </div>

                    <div className="mt-5 space-y-4">
                      {assistantHistory.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-[var(--border)] p-8 text-center text-xs text-[var(--muted)]">
                          Select a prompt above or ask a custom operational question below.
                        </div>
                      ) : (
                        assistantHistory.map((item, idx) => (
                          <div key={idx} className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-4">
                            <p className="text-xs font-semibold text-[var(--teal)]">You: {item.q}</p>
                            <p className="whitespace-pre-line text-sm text-[var(--text)]">{item.a}</p>
                            <p className="text-[11px] text-[var(--muted)]">
                              {item.usedGemini ? 'Gemini 4 Hydrogen' : 'Deterministic Fallback'} · {item.notice}
                            </p>
                          </div>
                        ))
                      )}
                    </div>

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void handleAskAssistant();
                      }}
                      className="mt-4 flex gap-2"
                    >
                      <input
                        value={assistantQuery}
                        onChange={(e) => setAssistantQuery(e.target.value)}
                        placeholder="Ask about active incidents, low supplies, vehicles, or route hazards..."
                        className="flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-4 py-2.5 text-sm"
                      />
                      <button
                        type="submit"
                        disabled={assistantLoading}
                        className="inline-flex items-center gap-2 rounded-lg bg-[var(--teal)] px-4 py-2.5 text-sm font-semibold text-[#061017] disabled:opacity-50 cursor-pointer"
                      >
                        <Send className="h-4 w-4" aria-hidden="true" />
                        {assistantLoading ? 'Thinking...' : 'Ask'}
                      </button>
                    </form>
                  </div>
                </div>
              )}

              {/* 9. DEMO SCENARIOS & AUDIT LOGS */}
              {activeTab === 'demo' && (
                <div className="space-y-6">
                  <div className="resq-card rounded-xl p-5">
                    <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] pb-4">
                      <div>
                        <p className="text-xs font-semibold text-[var(--orange)]">
                          DEMO MODE · CONTROLLED SIMULATION SCENARIOS
                        </p>
                        <h2 className="mt-1 font-display text-lg font-semibold">
                          Hackathon Demonstration Controls
                        </h2>
                        <p className="mt-1 text-xs text-[var(--muted)]">
                          All simulated readings, incidents, and notifications generated here are explicitly tagged [DEMO].
                        </p>
                      </div>
                      {canRespond && (
                        <button
                          type="button"
                          onClick={() => void handleResetDemo()}
                          className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] px-4 py-2 text-xs font-semibold text-[var(--text)] hover:border-[var(--red)]/50 cursor-pointer"
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          Reset Demo State
                        </button>
                      )}
                    </div>

                    {!canRespond ? (
                      <p className="mt-4 text-xs text-[var(--orange)]">
                        Demo scenario execution requires RESPONDER, LOGISTICS_MANAGER, or ADMIN role.
                      </p>
                    ) : (
                      <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        {[
                          {
                            id: 'heavy-rainfall',
                            title: '1. Heavy Rainfall Warning',
                            desc: 'Simulates 68.4 mm rain gauge spike and triggers Weather Agent risk classification.',
                          },
                          {
                            id: 'rising-water',
                            title: '2. Rising Water Level',
                            desc: 'Simulates 3.95 m stream level crossing critical threshold to trigger Disaster Engine.',
                          },
                          {
                            id: 'relief-shortage',
                            title: '3. Relief Supply Shortage',
                            desc: 'Runs Supply Agent for 650 residents to flag hydration and medical kit deficits.',
                          },
                          {
                            id: 'route-hazard',
                            title: '4. Route Hazard Closure',
                            desc: 'Injects a flooded underpass hazard and runs Route Agent detour verification.',
                          },
                          {
                            id: 'full-orchestration',
                            title: '5. Full Multi-Agent Orchestration',
                            desc: 'Triggers sensor -> detection -> AI Coordinator -> 4 operational agents -> Human Approval Gate.',
                          },
                        ].map((sc) => (
                          <div key={sc.id} className="resq-card-elevated flex flex-col justify-between rounded-xl p-4">
                            <div>
                              <h3 className="font-display text-sm font-semibold text-[var(--text)]">
                                {sc.title}
                              </h3>
                              <p className="mt-1.5 text-xs text-[var(--muted)]">{sc.desc}</p>
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleRunDemoScenario(sc.id)}
                              className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[var(--teal)] px-3 py-2 text-xs font-semibold text-[#061017] cursor-pointer"
                            >
                              <Play className="h-3.5 w-3.5" aria-hidden="true" />
                              Run Scenario
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Execution History & Audit Trail */}
                  <div className="grid gap-6 lg:grid-cols-2">
                    <div className="resq-card rounded-xl p-5">
                      <h3 className="font-display text-base font-semibold">Recent Agent Executions</h3>
                      <div className="mt-3 max-h-72 space-y-2 overflow-y-auto text-xs">
                        {executions.map((ex) => (
                          <div key={ex.id} className="rounded-lg bg-[var(--surface2)] p-3">
                            <div className="flex justify-between font-mono-tabular">
                              <span className="text-[var(--teal)]">{ex.agentName}</span>
                              <span className="text-[var(--muted)]">{ex.executionTimeMs} ms</span>
                            </div>
                            <p className="mt-1 text-[var(--text)]">{ex.task}</p>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="resq-card rounded-xl p-5">
                      <h3 className="font-display text-base font-semibold">Security Audit Logs (Admin)</h3>
                      {!isAdmin ? (
                        <p className="mt-3 text-xs text-[var(--muted)]">
                          Audit logs are restricted to ADMIN users.
                        </p>
                      ) : (
                        <div className="mt-3 max-h-72 space-y-2 overflow-y-auto text-xs">
                          {auditLogs.map((log) => (
                            <div key={log.id} className="rounded-lg bg-[var(--surface2)] p-3">
                              <div className="flex justify-between font-mono-tabular">
                                <span className="text-[var(--orange)]">{log.action}</span>
                                <span className="text-[var(--muted)]">
                                  {new Date(log.timestamp).toLocaleTimeString()}
                                </span>
                              </div>
                              <p className="mt-1 text-[var(--muted)]">
                                {log.userEmail ?? 'system'} · {log.entityType} {log.entityId ?? ''}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </main>
      </div>

      {/* Notification Centre Drawer */}
      {notifOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Notification centre"
        >
          <div className="flex h-full w-full max-w-md flex-col border-l border-[var(--border)] bg-[var(--surface)]">
            <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
              <div>
                <h2 className="font-display text-base font-semibold">Notification Centre</h2>
                <p className="text-xs text-[var(--muted)]">
                  Live alerts &amp; approval requests ({unreadCount} unread)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNotifOpen(false)}
                aria-label="Close notifications"
                className="rounded-lg border border-[var(--border)] p-1.5 text-[var(--muted)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-2.5 text-xs">
              <button
                type="button"
                onClick={async () => {
                  await apiRequest('/notifications/read-all', { method: 'POST' });
                  setNotifications((prev) => prev.map((n) => ({ ...n, readStatus: true })));
                }}
                className="font-medium text-[var(--teal)] hover:underline cursor-pointer"
              >
                Mark all read
              </button>
              <span className="text-[var(--muted)]">SSE Stream Connected</span>
            </div>

            <div className="flex-1 divide-y divide-[var(--border)] overflow-y-auto p-4">
              {notifications.length === 0 ? (
                <p className="py-8 text-center text-xs text-[var(--muted)]">No notifications yet.</p>
              ) : (
                notifications.map((n) => (
                  <div
                    key={n.id}
                    className={`py-3 ${n.readStatus ? 'opacity-65' : ''}`}
                    onClick={async () => {
                      if (!n.readStatus) {
                        await apiRequest(`/notifications/${n.id}/read`, { method: 'PATCH' });
                        setNotifications((prev) =>
                          prev.map((x) => (x.id === n.id ? { ...x, readStatus: true } : x))
                        );
                      }
                    }}
                  >
                    <div className="flex items-center justify-between text-[11px] text-[var(--muted)]">
                      <span className="font-semibold text-[var(--orange)]">
                        {n.notificationType} {n.isDemo ? '· DEMO' : ''}
                      </span>
                      <span>{new Date(n.createdAt).toLocaleTimeString()}</span>
                    </div>
                    <p className="mt-1 text-xs font-semibold text-[var(--text)]">{n.title}</p>
                    <p className="mt-0.5 text-xs text-[var(--muted)]">{n.message}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
