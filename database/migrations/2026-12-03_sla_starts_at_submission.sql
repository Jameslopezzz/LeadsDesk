-- The SLA clock now starts when a request is submitted (not when an employee validates it).
-- Back-fill requests that are still waiting for validation so their clock runs from submission too.
-- Requests that have already been validated keep the start time they have.
UPDATE tickets
   SET start_at = created_at
 WHERE start_at IS NULL
   AND status = 'Pending Validation';
