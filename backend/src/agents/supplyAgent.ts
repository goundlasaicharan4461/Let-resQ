import { getDb } from '../database/db.ts';
import {
  SeverityLevel,
  SupplyAgentOutput,
  SupplyRequirement,
} from '../../../shared/types/index.ts';

export function runSupplyAgent(params: {
  incidentId: string;
  severity: SeverityLevel;
  affectedEstimate?: number | null;
  customRequirements?: Array<{ resourceName: string; quantity: number }>;
}): SupplyAgentOutput {
  const db = getDb();
  const scaleFactor =
    params.affectedEstimate && params.affectedEstimate > 0
      ? Math.max(1, Math.ceil(params.affectedEstimate / 100))
      : params.severity === SeverityLevel.CRITICAL
        ? 4
        : params.severity === SeverityLevel.HIGH
          ? 3
          : 2;

  const targetDemand: Array<{ match: string; qty: number }> = params.customRequirements?.length
    ? params.customRequirements.map((r) => ({ match: r.resourceName, qty: r.quantity }))
    : [
        { match: 'Drinking Water', qty: 180 * scaleFactor },
        { match: 'Food Packets', qty: 120 * scaleFactor },
        { match: 'Medical Kits', qty: 40 * scaleFactor },
        { match: 'Thermal Blankets', qty: 60 * scaleFactor },
      ];

  const rows = db.prepare('SELECT * FROM resources').all() as Array<{
    id: string;
    resource_name: string;
    quantity: number;
    reserved_quantity: number;
    unit: string;
  }>;

  const requiredResources: SupplyRequirement[] = [];
  let hasShortage = false;
  let criticalShortage = false;

  for (const demand of targetDemand) {
    const matched = rows.find((r) =>
      r.resource_name.toLowerCase().includes(demand.match.toLowerCase())
    );
    const available = matched ? Math.max(0, matched.quantity - matched.reserved_quantity) : 0;
    const shortage = Math.max(0, demand.qty - available);
    if (shortage > 0) hasShortage = true;
    if (shortage >= demand.qty * 0.5) criticalShortage = true;

    requiredResources.push({
      resourceId: matched?.id ?? 'UNSTOCKED',
      resource: matched?.resource_name ?? demand.match,
      required_quantity: demand.qty,
      available_quantity: available,
      shortage,
      unit: matched?.unit ?? 'units',
    });
  }

  let priority = params.severity;
  let recommendation = 'Sufficient stock available for immediate staged allocation upon approval.';

  if (criticalShortage) {
    priority = SeverityLevel.CRITICAL;
    recommendation =
      'Critical relief shortage detected. Request emergency replenishment and prioritize hydration/medical kits.';
  } else if (hasShortage) {
    priority = params.severity === SeverityLevel.CRITICAL ? SeverityLevel.CRITICAL : SeverityLevel.HIGH;
    recommendation =
      'Partial inventory shortage identified. Allocate available reserves and issue replenishment request.';
  }

  return {
    agent: 'supply_agent',
    incident_id: params.incidentId,
    required_resources: requiredResources,
    recommendation,
    priority,
  };
}
