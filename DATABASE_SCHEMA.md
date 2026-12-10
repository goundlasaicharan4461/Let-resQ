# Let-resQ Database Schema

Database engine: Built-in Node.js SQLite (`node:sqlite` `DatabaseSync`) with Write-Ahead Logging (`PRAGMA journal_mode = WAL;`) and foreign keys enabled (`PRAGMA foreign_keys = ON;`).

## Tables

1. **`users`**
   - `id` (PK), `name`, `email` (UNIQUE), `password_hash` (`scrypt` salt:hash), `role` (`PUBLIC_USER` | `RESPONDER` | `LOGISTICS_MANAGER` | `ADMIN`), `is_demo`, `created_at`.
2. **`system_settings`**
   - `key` (PK), `value`, `updated_at` (tracks `demo_seeded` and operational flags).
3. **`incidents`**
   - `id` (PK), `title`, `description`, `incident_type`, `latitude`, `longitude`, `location_name`, `severity`, `confidence`, `priority_score`, `priority_breakdown_json`, `status`, `detection_source`, `affected_estimate`, `is_demo`, `reported_by_contact`, `created_at`, `updated_at`.
4. **`sensor_readings`**
   - `id` (PK), `sensor_id`, `sensor_type` (`RAIN_GAUGE` | `WATER_LEVEL`), `location_name`, `value`, `unit`, `latitude`, `longitude`, `timestamp`, `validation_status` (`VALID` | `INVALID_FORMAT` | `OUT_OF_RANGE` | `STALE_TIMESTAMP` | `DUPLICATE`), `sensor_status`, `is_demo`, `created_at`.
5. **`weather_records`**
   - `id` (PK), `location`, `latitude`, `longitude`, `rainfall_mm`, `temperature_c`, `weather_condition`, `wind_kph`, `source` (`OPEN_METEO` | `DEMO_FALLBACK`), `is_demo`, `timestamp`.
6. **`resources`**
   - `id` (PK), `resource_name`, `category`, `quantity`, `reserved_quantity`, `unit`, `min_threshold`, `storage_location`, `is_demo`, `updated_at`.
7. **`inventory_logs`**
   - `id` (PK), `resource_id`, `delta`, `reason`, `actor_id`, `created_at`.
8. **`vehicles`**
   - `id` (PK), `callsign`, `vehicle_type`, `capacity`, `capacity_unit`, `availability` (`AVAILABLE` | `IN_TRANSIT` | `MAINTENANCE`), `latitude`, `longitude`, `location_source`, `assigned_incident_id`, `dispatch_status`, `delivery_status`, `is_demo`, `updated_at`.
9. **`road_hazards`**
   - `id` (PK), `title`, `hazard_type`, `latitude`, `longitude`, `radius_km`, `active`, `is_demo`, `created_at`.
10. **`routes`**
    - `id` (PK), `incident_id`, `origin`, `destination`, `distance_km`, `estimated_minutes`, `hazards_json`, `polyline_json`, `verification_status`, `is_demo`, `created_at`.
11. **`agent_executions`**
    - `id` (PK), `incident_id`, `agent_name`, `task`, `input_json`, `output_json`, `status`, `execution_time_ms`, `error`, `created_at`.
12. **`approvals`**
    - `id` (PK), `incident_id`, `proposed_action`, `plan_json`, `requested_by`, `reviewed_by`, `approval_status` (`PENDING` | `APPROVED` | `REJECTED`), `review_reason`, `is_demo`, `created_at`, `reviewed_at`.
13. **`notifications`** & **`audit_logs`**
    - `notifications`: `id`, `user_id`, `target_role`, `incident_id`, `title`, `message`, `notification_type`, `is_demo`, `read_status`, `created_at`.
    - `audit_logs`: `id`, `user_id`, `user_email`, `action`, `entity_type`, `entity_id`, `timestamp`, `details_json`.

## Key Indexes
- `idx_incidents_status` on `incidents(status)`
- `idx_sensors_sensor_id` on `sensor_readings(sensor_id, timestamp)`
- `idx_agent_exec_name` on `agent_executions(agent_name, created_at)`
- `idx_notifications_created` on `notifications(created_at)`
- `idx_approvals_status` on `approvals(approval_status)`
- `idx_audit_timestamp` on `audit_logs(timestamp)`
