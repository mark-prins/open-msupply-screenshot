-- Program, requisition and site data for the docs screenshots that no Open
-- mSupply mutation can make on the docs stack. Run by tools/local-stack.sh
-- after tools/seed-docs.mjs (it finds the seed's records by code and
-- reference). Safe to rerun: inserts are INSERT OR IGNORE with fixed ids, and
-- updates set fixed values.

-- 1. Amara Diallo's (DOCS-PAT-09) BCG, recorded by another store. A dose is
-- always recorded for the store the mutation runs in, and Admin may write
-- Routine Immunisation documents only at EVAX, so the seed records it there and
-- this moves it to Gryffindor. The vaccination card treats a given dose whose
-- given_store_id is not the current store as recorded elsewhere.
UPDATE vaccination
   SET store_id = '80004C94067A4CE5A34FC343EB1B4306',
       given_store_id = '80004C94067A4CE5A34FC343EB1B4306'
 WHERE vaccine_course_dose_id = 'docs-vc-bcg-1'
   AND patient_link_id IN (SELECT id FROM name WHERE code = 'DOCS-PAT-09');

-- 2. Program indicator values at GRY (District Store program). The server makes
-- a requisition's indicator values when the requisition is created through
-- the API; the datafile's program requisitions were synced in and have none.
-- Lines and columns (indicator_line / indicator_column ids, datafile):
--   REGIMEN  "Regimen name"                   9FAA938A…  Value 19D6A7A9…, Comment FCD6F2EE…
--   REGIMEN  "Patients on first-line regimen" 6A5048A8…  Value 19D6A7A9…, Comment FCD6F2EE…
--   REGIMEN2 "Patients on second-line regimen" e2e_ind_line_regimen2_code1, Extra e2e_ind_col_regimen2_extra
-- Internal order #8 (GRY to Ravenclaw District Store, period p5): GRY's own
-- values (customer = GRY's own name) and its customer Hufflepuff Health
-- Centre's for the same period, which the Indicators tab's customer breakdown
-- lists when "Show extra fields on requisitions" is on (tools/overlay.json).
-- Customer requisition #1 (from Hufflepuff Health Centre, period p1): HUF's.
INSERT OR IGNORE INTO indicator_value (id, customer_name_link_id, store_id, period_id, indicator_line_id, indicator_column_id, value) VALUES
  ('docs-iv-gry-p5-name-value',    '6582C406F549451DABDBFE141B34F766', '80004C94067A4CE5A34FC343EB1B4306', '94F7566835914211B8E2D7A31A93E8E6', '9FAA938A50294262A85A95DEFCCF7A08', '19D6A7A9C4B94F3BBBD86C115A4DA02C', 'TDF/3TC/DTG'),
  ('docs-iv-gry-p5-name-comment',  '6582C406F549451DABDBFE141B34F766', '80004C94067A4CE5A34FC343EB1B4306', '94F7566835914211B8E2D7A31A93E8E6', '9FAA938A50294262A85A95DEFCCF7A08', 'FCD6F2EE02F045CBBF815DA8D601927B', 'Adult first-line'),
  ('docs-iv-gry-p5-first-value',   '6582C406F549451DABDBFE141B34F766', '80004C94067A4CE5A34FC343EB1B4306', '94F7566835914211B8E2D7A31A93E8E6', '6A5048A88CAB4F6983E4E8222EE6B25A', '19D6A7A9C4B94F3BBBD86C115A4DA02C', '312'),
  ('docs-iv-gry-p5-first-comment', '6582C406F549451DABDBFE141B34F766', '80004C94067A4CE5A34FC343EB1B4306', '94F7566835914211B8E2D7A31A93E8E6', '6A5048A88CAB4F6983E4E8222EE6B25A', 'FCD6F2EE02F045CBBF815DA8D601927B', 'Includes 14 started this month'),
  ('docs-iv-gry-p5-second-extra',  '6582C406F549451DABDBFE141B34F766', '80004C94067A4CE5A34FC343EB1B4306', '94F7566835914211B8E2D7A31A93E8E6', 'e2e_ind_line_regimen2_code1',      'e2e_ind_col_regimen2_extra',       '18'),
  ('docs-iv-huf-p5-name-value',    'B5364233E78E48C799B0EC7658135FD2', '80004C94067A4CE5A34FC343EB1B4306', '94F7566835914211B8E2D7A31A93E8E6', '9FAA938A50294262A85A95DEFCCF7A08', '19D6A7A9C4B94F3BBBD86C115A4DA02C', 'TDF/3TC/DTG'),
  ('docs-iv-huf-p5-first-value',   'B5364233E78E48C799B0EC7658135FD2', '80004C94067A4CE5A34FC343EB1B4306', '94F7566835914211B8E2D7A31A93E8E6', '6A5048A88CAB4F6983E4E8222EE6B25A', '19D6A7A9C4B94F3BBBD86C115A4DA02C', '96'),
  ('docs-iv-huf-p5-first-comment', 'B5364233E78E48C799B0EC7658135FD2', '80004C94067A4CE5A34FC343EB1B4306', '94F7566835914211B8E2D7A31A93E8E6', '6A5048A88CAB4F6983E4E8222EE6B25A', 'FCD6F2EE02F045CBBF815DA8D601927B', 'Two transferred in'),
  ('docs-iv-huf-p5-second-extra',  'B5364233E78E48C799B0EC7658135FD2', '80004C94067A4CE5A34FC343EB1B4306', '94F7566835914211B8E2D7A31A93E8E6', 'e2e_ind_line_regimen2_code1',      'e2e_ind_col_regimen2_extra',       '5'),
  ('docs-iv-huf-p1-name-value',    'B5364233E78E48C799B0EC7658135FD2', '80004C94067A4CE5A34FC343EB1B4306', 'F949D7F0A95C4397A75DB0192199DC03', '9FAA938A50294262A85A95DEFCCF7A08', '19D6A7A9C4B94F3BBBD86C115A4DA02C', 'TDF/3TC/DTG'),
  ('docs-iv-huf-p1-name-comment',  'B5364233E78E48C799B0EC7658135FD2', '80004C94067A4CE5A34FC343EB1B4306', 'F949D7F0A95C4397A75DB0192199DC03', '9FAA938A50294262A85A95DEFCCF7A08', 'FCD6F2EE02F045CBBF815DA8D601927B', 'Adult first-line'),
  ('docs-iv-huf-p1-first-value',   'B5364233E78E48C799B0EC7658135FD2', '80004C94067A4CE5A34FC343EB1B4306', 'F949D7F0A95C4397A75DB0192199DC03', '6A5048A88CAB4F6983E4E8222EE6B25A', '19D6A7A9C4B94F3BBBD86C115A4DA02C', '88'),
  ('docs-iv-huf-p1-first-comment', 'B5364233E78E48C799B0EC7658135FD2', '80004C94067A4CE5A34FC343EB1B4306', 'F949D7F0A95C4397A75DB0192199DC03', '6A5048A88CAB4F6983E4E8222EE6B25A', 'FCD6F2EE02F045CBBF815DA8D601927B', 'Three started this month'),
  ('docs-iv-huf-p1-second-extra',  'B5364233E78E48C799B0EC7658135FD2', '80004C94067A4CE5A34FC343EB1B4306', 'F949D7F0A95C4397A75DB0192199DC03', 'e2e_ind_line_regimen2_code1',      'e2e_ind_col_regimen2_extra',       '4');

-- 3. Figures on internal order #8's lines (all zero in the datafile; the order
-- is Sent, so the API can no longer edit them). Varied by row so the columns
-- don't repeat: stock on hand 100-340, AMC 50-170, suggested = 3 x AMC - SOH.
UPDATE requisition_line
   SET available_stock_on_hand = 100 + (rowid % 7) * 40,
       average_monthly_consumption = 50 + (rowid % 5) * 30,
       suggested_quantity = MAX(0, (50 + (rowid % 5) * 30) * 3 - (100 + (rowid % 7) * 40)),
       requested_quantity = MAX(0, (50 + (rowid % 5) * 30) * 3 - (100 + (rowid % 7) * 40))
 WHERE requisition_id = 'A83D4C87E6204B30A713700FCEC6A1E5'
   AND requested_quantity = 0 AND average_monthly_consumption = 0
   -- Not Sodium Chloride: an order for it puts it "on order" at GRY, and the
   -- requisitions shot req-no-available-stock-message needs GRY to have none.
   AND item_link_id NOT IN (SELECT id FROM item_link WHERE item_id IN (SELECT id FROM item WHERE code = '048548'));

-- 4. Sites (Manage > Sites). Site writes are only allowed on a standalone
-- central server, and the docs stack is a remote with central overridden, so
-- they go in here. Numbered as the stores' own site ids (GEN is on 6,
-- Hogwarts Dispensary on 4, the Ravenclaw health post on 7) so their store
-- columns fill. Site 4 has synced: a hardware id (its editor shows "Clear
-- hardware ID"), app and sync times.
INSERT OR IGNORE INTO site (id, code, name, hashed_password, sync_version, is_multi_device) VALUES
  (6, 'central', 'Central Server', '', 'V7', FALSE),
  (4, 'hogwarts-dispensary', 'Hogwarts Dispensary', '', 'V7', FALSE),
  (7, 'ravenclaw-health-post', 'Ravenclaw Health Post', '', 'V7', FALSE);
UPDATE site
   SET hardware_id = 'A4F2C91B-7E3D-4B08-9D6A-51C3E2F07B94',
       app_name = 'Open mSupply Desktop',
       app_version = '3.6.0',
       first_sync_datetime = datetime('now', '-120 days'),
       last_sync_datetime = datetime('now', '-2 hours'),
       last_connection_datetime = datetime('now', '-2 hours')
 WHERE id = 4;
