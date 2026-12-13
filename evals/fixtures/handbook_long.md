# Northstar Courier & Warehouse Operations Handbook

## 1. Regional Distribution Hubs
Northstar operates three primary sorting facilities across the coastal corridor. Hub Alpha in Portside runs Monday through Saturday from 05:00 to 22:00 with 14 loading bays, handles parcels up to 35 kg per unit, and is managed by Nadia Patel. Hub Beta in Riverbend runs continuously 24 hours from Monday morning through Friday midnight with 22 loading bays, handles freight pallets up to 450 kg, and is managed by David Chen. Hub Gamma in Hillcrest operates Tuesday through Sunday from 07:00 to 19:00 with 8 loading bays, specializes in same-day medical kits up to 12 kg, and is managed by Sofia Morales.

All three hubs share the same morning manifest freeze at 04:30 for next-wave dispatches, except Hub Gamma which freezes regional medical manifests at 06:15. Visitors at any hub must check in at Gate Desk B, wear high-visibility vests marked with visitor tags, and remain accompanied by a shift lead inside active forklift lanes.

## 2. Handheld Scanner & Terminal Error Codes
Warehouse floor tablets use the NovaScan v4 firmware and report numbered diagnostic alerts when barcode syncing fails. Error SCAN-104 indicates a dirty laser lens or glare on glossy shrink-wrap; wipe the optic window with an alcohol-free microfiber cloth and re-scan at a 20-degree tilt. Error SCAN-219 means the handheld lost local Wi-Fi roaming while switching access points; hold the green side trigger for 4 seconds to force a mesh reconnect without rebooting the device.

Error SCAN-408 signals a weight mismatch greater than 180 grams between the scale belt and the manifest label; divert the parcel to Spur Line 3 for manual re-weighing before sealing the cage. Error SCAN-512 occurs when the offline buffer fills past capacity or a battery drops below 8 percent during batch upload; dock the scanner in Cradle Bay 4 for 10 minutes before clearing the alert. Do not perform a factory reset on SCAN-408 or SCAN-512 because doing so erases queued delivery signatures.

## 3. Cold-Chain & Fragile Packaging Standards
Temperature-controlled shipments follow strict thermal insulation tiers based on transit duration. Tier A biologics require Phase-Change Bricks pre-conditioned at minus 18 degrees Celsius inside a 40 mm polyurethane liner, maintaining internal stability between 2 and 8 degrees Celsius for up to 36 hours. Tier B fresh produce uses standard gel packs chilled at 0 degrees Celsius inside waxed corrugated cartons, protecting cargo from ambient excursions up to 18 hours.

Glassware and optical instruments weighing over 4 kg must use double-walled cartons with at least 50 mm of molded pulp or air-cushion padding on all six faces. Any carton displaying a tilted shock-watch indicator turning red at receiving must be photographed immediately, tagged with an orange Quarantine Sticker, and held at Inspection Bench 2 rather than routed to outbound vans.

## 4. Shift Handover & Safety Escalation Protocols
Every outgoing shift lead completes a digital Safety Handover Log 15 minutes before shift change, recording open maintenance tickets and blocked aisles. If a conveyor belt jams on Sort Line 1 or 2, press the nearest yellow E-stop mushroom switch, tag the breaker with your personal padlock, and wait for Facility Engineering rather than reaching under rollers. Minor belt jams under 5 minutes still require an entry in the Safety Handover Log.

If an unknown liquid leaks from a parcel, evacuate the immediate 10-meter radius, pull the amber hazmat wall alert (never the red fire pull unless smoke or flame is visible), and stay upwind until the Safety Officer checks the SDS binder. For fire alarms, all personnel exit through the nearest marked perimeter door to Assembly Point North beside the flagpoles and wait for roll call from the Fire Warden within 4 minutes.

## 5. Customer Returns, Refunds & Damaged Claims
Retail parcel customers may submit return requests within 14 days of delivery when items remain unopened in original packaging, with a flat 12 percent restocking fee deducted from refunds. Enterprise contract accounts have a 30-day return window with 0 percent restocking fee when authorized through Portal Code RET-ENT. Perishable cold-chain deliveries are non-returnable after 7 days, though spoiled goods reported with timestamped photos within 24 hours qualify for a full replacement credit.

Damaged-in-transit claims require three clear photos: the outer shipping label, the external box damage, and the internal cushioning material. Claims missing internal cushioning photos are automatically placed in Pending Review for 5 business days before final adjustment.

## 6. Fleet Maintenance & Electric Van Charging
Northstar operates a mixed fleet of 42 electric delivery vans and 18 diesel box trucks. Electric vans deliver an average range of 210 km in mild weather, dropping to 180 km in winter when cabin heaters and defrosters run continuously. Drivers must plug electric vans into Level 2 stalls whenever returning with less than 35 percent battery, and reserve the two DC fast chargers solely for mid-day turnaround routes under 45 minutes.

Every morning before departure, drivers check tire pressure (48 PSI front, 55 PSI rear on electric vans; 65 PSI all around on diesel trucks), verify brake lights, and record odometer readings in the Fleet Tablet. Vans showing a yellow wrench warning light may complete local urban loops under 40 km/h only after Fleet Dispatch logs an exemption ticket.

## 7. Overtime, Leave & Night-Shift Policies
Scheduled night-shift workers operating between 22:00 and 05:00 receive an 18 percent overnight differential on base hourly pay. Weekend overtime requires written approval from the Hub Manager using internal request form Ops-Form-9 at least 48 hours prior to the shift, except during peak November retail surges when 12-hour notice suffices.

Paid time off requests over 3 consecutive days should be submitted 21 days in advance so route coverage can be balanced across hubs. Lost facility RFID badges must be reported to Gate Desk B within 2 hours so old credentials are deactivated; issuing a replacement badge carries a 25 dollar administrative fee after the first free replacement per calendar year.

## 8. Software Sync, API Limits & Offline Mode
Delivery tablets sync completed stops every 90 seconds over LTE when cellular signal stays above two bars. When drivers enter underground garages or rural dead zones, the app switches seamlessly into Offline Queue Mode and stores up to 500 signed delivery proofs locally in encrypted SQLite storage.

If a tablet remains offline for more than 6 hours and edits collide with dispatcher re-assignments, Northstar uses a "latest timestamp wins" conflict rule—except for Locked Pallets marked with status HOLD_CUSTOMS, which always preserve the central dispatcher lock until cleared manually by compliance staff.