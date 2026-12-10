import React, { useState } from 'react';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  CloudRain,
  Compass,
  Menu,
  Package,
  ShieldCheck,
  Truck,
  X,
  BookOpen,
} from 'lucide-react';

interface LandingPageProps {
  onOpenWorkspace: (preferredTab?: string) => void;
}

interface ResearchBrief {
  id: string;
  kicker: string;
  title: string;
  summary: string;
  readTime: string;
  body: string[];
}

const RESEARCH_BRIEFS: ResearchBrief[] = [
  {
    id: 'RES-01',
    kicker: 'Detection Architecture · 2026',
    title: 'Deterministic Threshold Rules Paired with Multi-Agent Contextual Synthesis',
    summary:
      'Why safety-critical flood detection must rely on calibrated rule engines before invoking generative models for response planning.',
    readTime: '4 min read',
    body: [
      'During rapid-onset urban flooding, relying exclusively on large language models to detect physical threshold breaches introduces latency and non-determinism. Let-resQ separates physical detection from contextual synthesis.',
      'Rain gauge and water-stream telemetry first pass deterministic validation: unit normalization (cm/in to m/mm), physical bounds checks, stale timestamp rejection (>30 min), and duplicate filtering.',
      'Once a location-specific threshold is crossed, the AI Coordinator dispatches structured tasks to the Weather, Route, Supply, and Vehicle agents—combining deterministic outputs with a human-readable operational brief that requires explicit administrator approval.',
    ],
  },
  {
    id: 'RES-02',
    kicker: 'Geospatial Routing · 2026',
    title: 'Hazard-Verified Relief Corridors Beyond Shortest-Path Navigation',
    summary:
      'Distance-only routing fails during monsoon waterlogging. Integrating road-closure polygons with explicit verification gates prevents unsafe dispatch.',
    readTime: '5 min read',
    body: [
      'Standard consumer routing optimizes for dry-weather travel time. In flood zones, an arterial underpass can become impassable minutes after heavy squalls.',
      'The Let-resQ Route Agent cross-checks candidate paths computed via Google Maps Routes API against active road-closure and waterlogging hazards, computing lateral detour waypoints when corridors intersect risk zones.',
      'Critically, a route is never marked safe merely because a mapping service returned geometry: every recommendation carries an explicit verification state (HAZARD_DETECTED, PENDING_VERIFICATION, or INCOMPLETE_DATA) until field responders confirm clearance.',
    ],
  },
  {
    id: 'RES-03',
    kicker: 'Human-Centered AI · 2026',
    title: 'Transparent Priority Scoring & Human-in-the-Loop Relief Dispatch',
    summary:
      'Preventing resource double-allocation and unverified automated dispatch through auditable approval gates and conservative uncertainty floors.',
    readTime: '4 min read',
    body: [
      'When field reports arrive with incomplete casualty or population counts, treating missing data as zero risk systematically under-prioritizes marginalized corridors.',
      'Let-resQ applies a transparent decision-support score combining Severity, Urgency, Verified Impact (with a conservative uncertainty baseline when population counts are unverified), and Time Sensitivity.',
      'Every supply reservation and vehicle assignment enters a formal Approval Gate reviewed by an authorized Operations Administrator, generating an immutable audit trail.',
    ],
  },
];

const AGENT_CARDS = [
  {
    name: 'Weather Agent',
    role: 'Meteorological & Rain Gauge Analysis',
    color: 'var(--teal)',
    icon: CloudRain,
    description:
      'Ingests rain gauge readings and weather feeds, evaluates rainfall intensity against regional thresholds, and classifies flood-related weather risk.',
    outputTag: 'weather_agent · rainfall_mm · risk_level',
  },
  {
    name: 'Route Agent',
    role: 'Hazard-Aware Corridor Verification',
    color: 'var(--orange)',
    icon: Compass,
    description:
      'Cross-references Google Maps Routes paths against reported flooded roads and closures, generating detour corridors with explicit verification status.',
    outputTag: 'route_agent · hazards · route_status',
  },
  {
    name: 'Supply Agent',
    role: 'Relief Inventory & Shortage Matching',
    color: 'var(--teal)',
    icon: Package,
    description:
      'Tracks food packets, drinking water, medical kits, and shelter stock, calculating shortages and prioritizing replenishment per incident.',
    outputTag: 'supply_agent · required_resources · shortage',
  },
  {
    name: 'Vehicle Agent',
    role: 'Fleet Readiness & Dispatch Tracking',
    color: 'var(--orange)',
    icon: Truck,
    description:
      'Matches available ambulances, rescue units, relief trucks, and water tankers by capacity while preventing double-allocation.',
    outputTag: 'vehicle_agent · availability · delivery_status',
  },
  {
    name: 'AI Coordinator',
    role: 'Central Orchestrator & Operator Assistant',
    color: 'var(--teal)',
    icon: ShieldCheck,
    description:
      'Coordinates all four operational agents, synthesizes explainable response plans for human approval, and grounds operator Q&A in authorized data.',
    outputTag: 'coordinator_agent · response_plan · approval_gate',
  },
];

const WORKFLOW_STEPS = [
  { num: '01', title: 'Information Collection', desc: 'Rain gauges, water-level streams, weather feeds, and citizen reports.' },
  { num: '02', title: 'Data Validation', desc: 'Unit normalization, bounds checking, stale-data and duplicate filtering.' },
  { num: '03', title: 'Disaster Detection', desc: 'Configurable per-location threshold rules and multi-source correlation.' },
  { num: '04', title: 'AI Assessment', desc: 'AI Coordinator dispatches structured tasks to all four specialist agents.' },
  { num: '05', title: 'Risk Classification', desc: 'Explainable LOW–CRITICAL scoring with confidence and missing-data flags.' },
  { num: '06', title: 'Response Planning', desc: 'Unified route, supply allocation, and vehicle recommendation brief.' },
  { num: '07', title: 'Human Approval', desc: 'Authorized administrator reviews and approves before real-world dispatch.' },
  { num: '08', title: 'Execution & Tracking', desc: 'Vehicles dispatched, stock reserved, and teams notified in real time.' },
  { num: '09', title: 'Monitoring', desc: 'Live telemetry trends, route hazard updates, and delivery progress.' },
  { num: '10', title: 'Resolution', desc: 'Incident closure, fleet release to standby, and complete audit history.' },
];

export const LandingPage: React.FC<LandingPageProps> = ({ onOpenWorkspace }) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeBrief, setActiveBrief] = useState<ResearchBrief | null>(null);

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      {/* 1. Navigation */}
      <header className="sticky top-0 z-40 border-b border-[var(--border)] bg-[var(--bg)]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-4 py-4 sm:px-6 lg:px-8">
          <a
            href="#top"
            className="font-display text-xl font-bold tracking-tight text-[var(--text)] whitespace-nowrap shrink-0"
          >
            Let-<span className="text-[var(--teal)]">resQ</span>
          </a>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-[var(--muted)]"
          >
            <a href="#mission" className="hover:text-[var(--text)] transition-colors whitespace-nowrap shrink-0">
              Mission
            </a>
            <a href="#agents" className="hover:text-[var(--text)] transition-colors whitespace-nowrap shrink-0">
              AI Agents
            </a>
            <a href="#workflow" className="hover:text-[var(--text)] transition-colors whitespace-nowrap shrink-0">
              Workflow
            </a>
            <a href="#capabilities" className="hover:text-[var(--text)] transition-colors whitespace-nowrap shrink-0">
              Capabilities
            </a>
            <a href="#research" className="hover:text-[var(--text)] transition-colors whitespace-nowrap shrink-0">
              Research
            </a>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onOpenWorkspace()}
              className="hidden sm:inline-flex items-center gap-2 rounded-lg bg-[var(--teal)] px-4 py-2 text-sm font-semibold text-[#061017] transition-colors hover:bg-[var(--teal-dark)] hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              Open Workspace
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-expanded={mobileMenuOpen}
              aria-label="Toggle mobile navigation"
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border)] text-[var(--text)] md:hidden cursor-pointer"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* 12. Existing responsive mobile navigation */}
        {mobileMenuOpen && (
          <div className="border-t border-[var(--border)] bg-[var(--surface)] px-4 py-4 md:hidden">
            <nav aria-label="Mobile navigation" className="flex flex-col gap-3 text-sm font-medium">
              <a
                href="#mission"
                onClick={() => setMobileMenuOpen(false)}
                className="py-1.5 text-[var(--muted)] hover:text-[var(--text)]"
              >
                Mission
              </a>
              <a
                href="#agents"
                onClick={() => setMobileMenuOpen(false)}
                className="py-1.5 text-[var(--muted)] hover:text-[var(--text)]"
              >
                AI Agents
              </a>
              <a
                href="#workflow"
                onClick={() => setMobileMenuOpen(false)}
                className="py-1.5 text-[var(--muted)] hover:text-[var(--text)]"
              >
                Workflow
              </a>
              <a
                href="#capabilities"
                onClick={() => setMobileMenuOpen(false)}
                className="py-1.5 text-[var(--muted)] hover:text-[var(--text)]"
              >
                Capabilities
              </a>
              <a
                href="#research"
                onClick={() => setMobileMenuOpen(false)}
                className="py-1.5 text-[var(--muted)] hover:text-[var(--text)]"
              >
                Research
              </a>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenWorkspace();
                }}
                className="mt-2 inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--teal)] px-4 py-2.5 text-sm font-semibold text-[#061017] cursor-pointer"
              >
                Open Command Workspace
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </nav>
          </div>
        )}
      </header>

      <main id="top">
        {/* 2. Hero Section */}
        <section className="relative overflow-hidden border-b border-[var(--border)] resq-grid-bg">
          <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 py-16 sm:px-6 lg:grid-cols-12 lg:px-8 lg:py-24">
            <div className="lg:col-span-7">
              <p className="text-xs font-medium tracking-wide text-[var(--teal)]">
                Intelligence for Humanity · Multi-Agent Disaster Coordination
              </p>
              <h1 className="mt-4 font-display text-4xl font-bold tracking-tight text-[var(--text)] sm:text-5xl lg:text-[3.5rem] lg:leading-[1.08]">
                When every second matters,{' '}
                <span className="text-[var(--teal)]">resQ responds.</span>
              </h1>
              <p className="mt-6 max-w-2xl text-base leading-relaxed text-[var(--muted)] sm:text-lg">
                Let-resQ unifies rain gauge telemetry, stream water-level sensors, hazard-aware routing,
                relief inventory, and emergency fleet dispatch through five coordinated AI agents under
                verified human command.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={() => onOpenWorkspace()}
                  className="inline-flex items-center gap-2 rounded-lg bg-[var(--teal)] px-6 py-3 text-sm font-semibold text-[#061017] transition-colors hover:bg-[var(--teal-dark)] hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Launch Command Workspace
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
                <a
                  href="#agents"
                  className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-5 py-3 text-sm font-medium text-[var(--text)] transition-colors hover:border-[var(--teal)]/40 whitespace-nowrap shrink-0"
                >
                  Explore AI Architecture
                </a>
              </div>

              <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-[var(--muted)]">
                <span>Deterministic Rule Detection</span>
                <span aria-hidden="true">·</span>
                <span>5 Specialised AI Agents</span>
                <span aria-hidden="true">·</span>
                <span>Human Approval Gate</span>
                <span aria-hidden="true">·</span>
                <span>Google Maps &amp; Gemini Integrated</span>
              </div>
            </div>

            {/* 3. Emergency Intelligence Overview (Explicitly labeled Demo Preview) */}
            <div className="lg:col-span-5">
              <div className="resq-card rounded-2xl p-6 shadow-2xl">
                <div className="flex items-center justify-between border-b border-[var(--border)] pb-4">
                  <div>
                    <p className="text-xs font-medium text-[var(--orange)]">
                      DEMO PREVIEW · SIMULATED TELEMETRY
                    </p>
                    <h2 className="mt-1 font-display text-lg font-semibold text-[var(--text)]">
                      Emergency Intelligence Overview
                    </h2>
                  </div>
                  <Activity className="h-5 w-5 text-[var(--teal)]" aria-hidden="true" />
                </div>

                <div className="mt-5 grid grid-cols-2 gap-4">
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-4">
                    <p className="text-xs text-[var(--muted)]">Rain Gauge (Demo)</p>
                    <p className="mt-1 font-mono-tabular text-2xl font-semibold text-[var(--text)]">
                      42.1 <span className="text-xs text-[var(--muted)]">mm</span>
                    </p>
                    <p className="mt-1 text-xs text-[var(--orange)]">Moderate Watch</p>
                  </div>

                  <div className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-4">
                    <p className="text-xs text-[var(--muted)]">Stream Level (Demo)</p>
                    <p className="mt-1 font-mono-tabular text-2xl font-semibold text-[var(--text)]">
                      3.18 <span className="text-xs text-[var(--muted)]">m</span>
                    </p>
                    <p className="mt-1 text-xs text-[var(--red)]">Above 2.8m Threshold</p>
                  </div>

                  <div className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-4">
                    <p className="text-xs text-[var(--muted)]">Fleet Standby (Demo)</p>
                    <p className="mt-1 font-mono-tabular text-2xl font-semibold text-[var(--teal)]">
                      4 / 5
                    </p>
                    <p className="mt-1 text-xs text-[var(--muted)]">Units Ready</p>
                  </div>

                  <div className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-4">
                    <p className="text-xs text-[var(--muted)]">Route Safety</p>
                    <p className="mt-1 font-mono-tabular text-sm font-semibold text-[var(--orange)]">
                      HAZARD FLAGGED
                    </p>
                    <p className="mt-1 text-xs text-[var(--muted)]">Verification Active</p>
                  </div>
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-[var(--border)] pt-4 text-xs text-[var(--muted)]">
                  <span>Values labeled DEMO until live sensors connect</span>
                  <button
                    type="button"
                    onClick={() => onOpenWorkspace('demo')}
                    className="font-semibold text-[var(--teal)] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Run Live Demo →
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 4. Our Mission & 5. Mission Points */}
        <section id="mission" className="border-b border-[var(--border)] py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="grid gap-12 lg:grid-cols-12">
              <div className="lg:col-span-5">
                <p className="text-xs font-medium text-[var(--teal)]">Our Mission</p>
                <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-[var(--text)]">
                  Closing the critical gap between early warning and coordinated relief.
                </h2>
                <p className="mt-4 text-base text-[var(--muted)]">
                  During floods and severe weather emergencies, field responders struggle with fragmented
                  sensor data, flooded arterial roads, disconnected vehicle fleets, and untracked supply
                  shortages. Let-resQ connects detection directly to verified logistics.
                </p>
              </div>

              <div className="grid gap-5 sm:grid-cols-2 lg:col-span-7">
                <div className="resq-card rounded-xl p-6">
                  <p className="text-xs font-medium text-[var(--teal)]">01 · Validated Telemetry</p>
                  <h3 className="mt-2 font-display text-lg font-semibold">Sensor &amp; Manual Ingestion</h3>
                  <p className="mt-2 text-sm text-[var(--muted)]">
                    Ingests HTTP rain gauge and stream sensors alongside manual field entries, rejecting
                    stale or out-of-range measurements before triggering alerts.
                  </p>
                </div>

                <div className="resq-card rounded-xl p-6">
                  <p className="text-xs font-medium text-[var(--orange)]">02 · Safe Corridors</p>
                  <h3 className="mt-2 font-display text-lg font-semibold">Hazard-Checked Routing</h3>
                  <p className="mt-2 text-sm text-[var(--muted)]">
                    Never labels a route safe by distance alone. Intersects paths with flooded roads and
                    flags incomplete field verification transparently.
                  </p>
                </div>

                <div className="resq-card rounded-xl p-6">
                  <p className="text-xs font-medium text-[var(--teal)]">03 · Supply Precision</p>
                  <h3 className="mt-2 font-display text-lg font-semibold">Shortage-Aware Allocation</h3>
                  <p className="mt-2 text-sm text-[var(--muted)]">
                    Matches drinking water, food packets, and medical kits against live reserved stock and
                    surfaces deficits before dispatch.
                  </p>
                </div>

                <div className="resq-card rounded-xl p-6">
                  <p className="text-xs font-medium text-[var(--red)]">04 · Human Authority</p>
                  <h3 className="mt-2 font-display text-lg font-semibold">Mandatory Approval Gate</h3>
                  <p className="mt-2 text-sm text-[var(--muted)]">
                    AI agents synthesize plans and explain scores, while authorized human administrators hold
                    exclusive approval authority for dispatch.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 6. Connected Intelligence Network Illustration & 7. Five AI Agent Cards */}
        <section id="agents" className="border-b border-[var(--border)] bg-[var(--surface)]/40 py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="grid items-center gap-12 lg:grid-cols-12">
              <div className="lg:col-span-5">
                <p className="text-xs font-medium text-[var(--teal)]">Multi-Agent Architecture</p>
                <h2 className="mt-3 font-display text-3xl font-bold tracking-tight">
                  Connected Intelligence Network
                </h2>
                <p className="mt-4 text-base text-[var(--muted)]">
                  Rather than operating as disconnected chatbots, Let-resQ agents exchange structured JSON
                  assessments through a central AI Coordinator, anchored to deterministic validation and
                  role-based human approval.
                </p>

                <div className="mt-8 flex justify-center">
                  <svg
                    viewBox="0 0 360 360"
                    className="h-72 w-72 sm:h-80 sm:w-80"
                    role="img"
                    aria-label="Let-resQ connected multi-agent orbit architecture diagram"
                  >
                    <circle
                      cx="180"
                      cy="180"
                      r="138"
                      fill="none"
                      stroke="rgba(70,224,189,0.18)"
                      strokeDasharray="6 6"
                      className="orbit-ring-slow"
                    />
                    <circle
                      cx="180"
                      cy="180"
                      r="86"
                      fill="none"
                      stroke="rgba(173,205,211,0.16)"
                    />

                    {/* Spokes */}
                    <line x1="180" y1="180" x2="180" y2="42" stroke="rgba(70,224,189,0.35)" strokeWidth="1.5" />
                    <line x1="180" y1="180" x2="318" y2="180" stroke="rgba(255,173,117,0.35)" strokeWidth="1.5" />
                    <line x1="180" y1="180" x2="180" y2="318" stroke="rgba(70,224,189,0.35)" strokeWidth="1.5" />
                    <line x1="180" y1="180" x2="42" y2="180" stroke="rgba(255,173,117,0.35)" strokeWidth="1.5" />

                    {/* Center Coordinator Node */}
                    <circle cx="180" cy="180" r="46" fill="#0e1d27" stroke="#46e0bd" strokeWidth="2" />
                    <text x="180" y="176" textAnchor="middle" fill="#edf8f6" fontSize="11" fontWeight="700" fontFamily="Space Grotesk">
                      AI
                    </text>
                    <text x="180" y="191" textAnchor="middle" fill="#46e0bd" fontSize="10" fontWeight="600" fontFamily="DM Sans">
                      Coordinator
                    </text>

                    {/* Outer 4 Agent Nodes */}
                    <g>
                      <circle cx="180" cy="42" r="28" fill="#132630" stroke="#46e0bd" strokeWidth="1.5" />
                      <text x="180" y="45" textAnchor="middle" fill="#edf8f6" fontSize="10" fontWeight="600">Weather</text>
                    </g>
                    <g>
                      <circle cx="318" cy="180" r="28" fill="#132630" stroke="#ffad75" strokeWidth="1.5" />
                      <text x="318" y="183" textAnchor="middle" fill="#edf8f6" fontSize="10" fontWeight="600">Route</text>
                    </g>
                    <g>
                      <circle cx="180" cy="318" r="28" fill="#132630" stroke="#46e0bd" strokeWidth="1.5" />
                      <text x="180" y="321" textAnchor="middle" fill="#edf8f6" fontSize="10" fontWeight="600">Supply</text>
                    </g>
                    <g>
                      <circle cx="42" cy="180" r="28" fill="#132630" stroke="#ffad75" strokeWidth="1.5" />
                      <text x="42" y="183" textAnchor="middle" fill="#edf8f6" fontSize="10" fontWeight="600">Vehicle</text>
                    </g>
                  </svg>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:col-span-7">
                {AGENT_CARDS.map((agent) => {
                  const Icon = agent.icon;
                  return (
                    <article
                      key={agent.name}
                      className={`resq-card rounded-xl p-5 ${
                        agent.name === 'AI Coordinator' ? 'sm:col-span-2' : ''
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-xs font-medium text-[var(--muted)]">{agent.role}</p>
                          <h3 className="mt-1 font-display text-lg font-semibold text-[var(--text)]">
                            {agent.name}
                          </h3>
                        </div>
                        <Icon className="h-5 w-5 shrink-0" style={{ color: agent.color }} aria-hidden="true" />
                      </div>
                      <p className="mt-3 text-sm text-[var(--muted)]">{agent.description}</p>
                      <p className="mt-3 font-mono-tabular text-xs text-[var(--teal)]">
                        {agent.outputTag}
                      </p>
                    </article>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* 8. Workflow Section */}
        <section id="workflow" className="border-b border-[var(--border)] py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl">
              <p className="text-xs font-medium text-[var(--teal)]">End-to-End Pipeline</p>
              <h2 className="mt-3 font-display text-3xl font-bold tracking-tight">
                Ten-Stage Emergency Response Workflow
              </h2>
              <p className="mt-3 text-base text-[var(--muted)]">
                Every incoming reading and incident report moves through auditable validation, detection,
                multi-agent planning, and administrator sign-off.
              </p>
            </div>

            <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              {WORKFLOW_STEPS.map((step) => (
                <div key={step.num} className="resq-card rounded-xl p-4">
                  <span className="font-mono-tabular text-xs font-semibold text-[var(--teal)]">
                    {step.num}
                  </span>
                  <h3 className="mt-2 font-display text-base font-semibold text-[var(--text)]">
                    {step.title}
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-[var(--muted)]">{step.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 9. Platform Capabilities */}
        <section id="capabilities" className="border-b border-[var(--border)] bg-[var(--surface)]/40 py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div>
                <p className="text-xs font-medium text-[var(--teal)]">Operational Capabilities</p>
                <h2 className="mt-3 font-display text-3xl font-bold tracking-tight">
                  Built for Real-World Constraints &amp; Transparency
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onOpenWorkspace('map')}
                className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--teal)] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                Inspect Live Workspace
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
              <div className="resq-card rounded-xl p-6">
                <CheckCircle2 className="h-5 w-5 text-[var(--teal)]" aria-hidden="true" />
                <h3 className="mt-4 font-display text-lg font-semibold">Manual Sensor Fallback</h3>
                <p className="mt-2 text-sm text-[var(--muted)]">
                  Supports HTTP telemetry ingestion alongside manual field-gauge submission when physical
                  hardware is offline.
                </p>
              </div>
              <div className="resq-card rounded-xl p-6">
                <CheckCircle2 className="h-5 w-5 text-[var(--orange)]" aria-hidden="true" />
                <h3 className="mt-4 font-display text-lg font-semibold">Google Maps &amp; Routes</h3>
                <p className="mt-2 text-sm text-[var(--muted)]">
                  Maps JavaScript API and Routes API visualize incidents, depots, hazards, and verified
                  corridors with graceful offline fallback.
                </p>
              </div>
              <div className="resq-card rounded-xl p-6">
                <CheckCircle2 className="h-5 w-5 text-[var(--teal)]" aria-hidden="true" />
                <h3 className="mt-4 font-display text-lg font-semibold">Gemini Grounded Assistant</h3>
                <p className="mt-2 text-sm text-[var(--muted)]">
                  Answers operational questions strictly from authorized database state, never fabricating
                  live sensor or supply numbers.
                </p>
              </div>
              <div className="resq-card rounded-xl p-6">
                <CheckCircle2 className="h-5 w-5 text-[var(--red)]" aria-hidden="true" />
                <h3 className="mt-4 font-display text-lg font-semibold">RBAC &amp; Audit Trails</h3>
                <p className="mt-2 text-sm text-[var(--muted)]">
                  Enforces PUBLIC_USER, RESPONDER, LOGISTICS_MANAGER, and ADMIN boundaries with immutable
                  action logs.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 10. Research Publications */}
        <section id="research" className="border-b border-[var(--border)] py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl">
              <p className="text-xs font-medium text-[var(--teal)]">Technical Briefs</p>
              <h2 className="mt-3 font-display text-3xl font-bold tracking-tight">
                Research &amp; System Design Notes
              </h2>
            </div>

            <div className="mt-10 grid gap-6 md:grid-cols-3">
              {RESEARCH_BRIEFS.map((brief) => (
                <article key={brief.id} className="resq-card flex flex-col justify-between rounded-xl p-6">
                  <div>
                    <p className="text-xs text-[var(--muted)]">
                      {brief.kicker} · {brief.readTime}
                    </p>
                    <h3 className="mt-3 font-display text-lg font-semibold text-[var(--text)]">
                      {brief.title}
                    </h3>
                    <p className="mt-3 text-sm text-[var(--muted)]">{brief.summary}</p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setActiveBrief(brief)}
                    className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-[var(--teal)] hover:underline w-fit cursor-pointer"
                  >
                    <BookOpen className="h-4 w-4" aria-hidden="true" />
                    Read Technical Brief
                  </button>
                </article>
              ))}
            </div>
          </div>
        </section>
      </main>

      {/* 11. Footer */}
      <footer className="bg-[var(--surface)]/60 py-12">
        <div className="mx-auto flex max-w-7xl flex-col justify-between gap-6 px-4 sm:flex-row sm:items-center sm:px-6 lg:px-8">
          <div>
            <span className="font-display text-lg font-bold text-[var(--text)]">
              Let-<span className="text-[var(--teal)]">resQ</span>
            </span>
            <p className="mt-1 text-xs text-[var(--muted)]">
              Intelligence for Humanity · Decision-support platform requiring authorized human review.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-xs text-[var(--muted)]">
            <a href="#mission" className="hover:text-[var(--text)]">Mission</a>
            <a href="#agents" className="hover:text-[var(--text)]">AI Agents</a>
            <a href="#workflow" className="hover:text-[var(--text)]">Workflow</a>
            <button
              type="button"
              onClick={() => onOpenWorkspace()}
              className="font-semibold text-[var(--teal)] hover:underline cursor-pointer"
            >
              Command Workspace
            </button>
          </div>
        </div>
      </footer>

      {/* Technical Brief Reader Modal */}
      {activeBrief && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="brief-modal-title"
        >
          <div className="resq-card max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl p-6 sm:p-8">
            <div className="flex items-start justify-between gap-4 border-b border-[var(--border)] pb-4">
              <div>
                <p className="text-xs text-[var(--teal)]">
                  {activeBrief.kicker} · {activeBrief.readTime}
                </p>
                <h3 id="brief-modal-title" className="mt-2 font-display text-2xl font-bold">
                  {activeBrief.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveBrief(null)}
                aria-label="Close technical brief"
                className="rounded-lg border border-[var(--border)] p-2 text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-5 space-y-4 text-sm leading-relaxed text-[var(--muted)]">
              {activeBrief.body.map((para, idx) => (
                <p key={idx}>{para}</p>
              ))}
            </div>
            <div className="mt-6 flex justify-end border-t border-[var(--border)] pt-4">
              <button
                type="button"
                onClick={() => setActiveBrief(null)}
                className="rounded-lg bg-[var(--teal)] px-4 py-2 text-sm font-semibold text-[#061017] cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
