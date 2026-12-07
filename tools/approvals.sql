-- Remote authorisation statuses for the docs screenshots, run by
-- tools/local-stack.sh after tools/seed-docs.mjs. In a real deployment these
-- come from mSupply's remote authorisation process over sync; there is no
-- Open mSupply mutation for them. Rows are found by the seed's references:
-- a transferred requisition keeps the request's theirReference, so each update
-- hits both the internal order and the customer requisition made from it.

UPDATE requisition SET approval_status = 'APPROVED'
 WHERE their_reference IN ('docs-io-auth-approved', 'docs-req-auth-approved');
UPDATE requisition SET approval_status = 'PENDING'
 WHERE their_reference IN ('docs-io-auth-pending', 'docs-req-auth-pending');

-- Approved quantities: all approved as requested except one line cut back,
-- with the authoriser's comment.
UPDATE requisition_line SET approved_quantity = requested_quantity
 WHERE requisition_id IN (SELECT id FROM requisition WHERE their_reference IN ('docs-io-auth-approved', 'docs-req-auth-approved'));
UPDATE requisition_line SET approved_quantity = requested_quantity / 2, approval_comment = 'Reduced: high stock at the district store'
 WHERE requisition_id IN (SELECT id FROM requisition WHERE their_reference IN ('docs-io-auth-approved', 'docs-req-auth-approved'))
   AND item_link_id IN (SELECT id FROM item WHERE code = '088882');
