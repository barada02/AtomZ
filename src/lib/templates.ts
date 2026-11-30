/**
 * Evidence checklists. One per industry; the AI tasks are generic and read the shot
 * description from here, so a new industry is data, not code (later: load from Firestore).
 */
export interface Shot {
  id: string;
  title: string;
  /** Shown to the person taking the photo. */
  hint: string;
  /** Sent to the model: what should be in the photo. */
  subject: string;
  /** Sent to the model: the one thing this photo must prove. */
  requirement: string;
}

export interface Template {
  id: string;
  name: string;
  industry: string;
  icon: string;
  blurb: string;
  /** Who reads the finished evidence set. */
  reviewer: string;
  /** Rules the cloud review checks the evidence against. */
  policy: string;
  notePlaceholder: string;
  shots: Shot[];
}

export const TEMPLATES: Template[] = [
  {
    id: 'return-claim',
    name: 'Damaged item claim',
    industry: 'Retail & e-commerce',
    icon: '📦',
    blurb: 'Returns, warranty and shipping-damage claims that get approved the first time.',
    reviewer: 'seller support agent',
    policy:
      'Claims must be filed within 30 days of delivery. Damage must be clearly visible in at least one photo. ' +
      'The serial or model number must be readable so it can be matched to the order. ' +
      'For damage in transit, a photo of the shipping box is required. Cosmetic wear from use is not covered.',
    notePlaceholder: 'e.g. The mug arrived with a crack along the handle. Box was dented on one corner.',
    shots: [
      { id: 'whole', title: 'Whole item', hint: 'Step back so the entire product fits in the frame.', subject: 'the entire product', requirement: 'the whole product is in the frame' },
      { id: 'damage', title: 'Damage close-up', hint: 'Get close to the crack, dent, tear or stain. Good light helps.', subject: 'the damaged area of the product', requirement: 'physical damage (crack, dent, tear, scratch, stain or broken part) is clearly visible' },
      { id: 'label', title: 'Serial or model label', hint: 'Fill the frame with the sticker or plate so the numbers are readable.', subject: "the product's label, sticker or serial plate", requirement: 'a serial number, model number or barcode can be read' },
      { id: 'box', title: 'Shipping box', hint: 'Show the outside of the box, including any damage to it.', subject: 'the shipping box or packaging', requirement: 'the outside of a box or package is clearly visible' },
    ],
  },
  {
    id: 'move-out',
    name: 'Rental move-out',
    industry: 'Property & rentals',
    icon: '🏠',
    blurb: 'Room-by-room proof of condition, so deposit disputes are settled with facts.',
    reviewer: 'property manager',
    policy:
      'Tenants return the unit in the condition it was received, apart from normal wear. ' +
      'Deductions are allowed only for damage or cleaning visible in photos. ' +
      'A readable final meter reading is required to close utility billing.',
    notePlaceholder: 'e.g. Small mark on the bedroom wall was there at move-in. Everything else cleaned.',
    shots: [
      { id: 'kitchen', title: 'Kitchen', hint: 'Show countertops, sink and appliances in one shot.', subject: 'a kitchen with countertops, sink or appliances', requirement: 'kitchen surfaces are visible clearly enough to judge cleanliness' },
      { id: 'bathroom', title: 'Bathroom', hint: 'Capture the sink, toilet and shower or tub.', subject: 'a bathroom with sink, toilet, shower or tub', requirement: 'bathroom fixtures are visible clearly enough to judge cleanliness' },
      { id: 'walls', title: 'Walls & floors', hint: 'Get close enough that marks or scuffs would show.', subject: 'a wall or floor surface', requirement: 'a wall or floor is shown close enough to see marks or damage' },
      { id: 'meter', title: 'Meter reading', hint: 'Fill the frame with the meter display.', subject: 'a utility meter', requirement: 'the meter digits can be read' },
    ],
  },
  {
    id: 'field-job',
    name: 'Job completion proof',
    industry: 'Field service & utilities',
    icon: '🛠️',
    blurb: 'Technicians prove the job is done right before they leave the site.',
    reviewer: 'dispatch supervisor',
    policy:
      'A job is closed only with before and after photos of the same equipment. ' +
      'The equipment rating plate must be readable to match the asset record. ' +
      'The work area must be left clean, with no tools or debris.',
    notePlaceholder: 'e.g. Replaced the condenser fan motor. Unit tested and running.',
    shots: [
      { id: 'before', title: 'Before', hint: 'The equipment as you found it.', subject: 'equipment or an installation before work', requirement: 'the equipment is clearly visible' },
      { id: 'after', title: 'After', hint: 'The same view, after the repair or install.', subject: 'the finished installation or repair', requirement: 'the finished equipment is clearly visible' },
      { id: 'plate', title: 'Rating plate', hint: 'Close-up of the model / serial plate.', subject: "the equipment's rating plate or label", requirement: 'the model or serial number on the plate can be read' },
      { id: 'area', title: 'Work area', hint: 'Show the site is clean and safe.', subject: 'the work area around the equipment', requirement: 'the area is visible and free of tools, packaging and debris' },
    ],
  },
  {
    id: 'vehicle',
    name: 'Vehicle damage report',
    industry: 'Auto insurance & fleets',
    icon: '🚗',
    blurb: 'First notice of loss with the photos an adjuster actually needs.',
    reviewer: 'claims adjuster',
    policy:
      'The damaged area must be clearly visible, with a wider shot showing where it is on the vehicle. ' +
      'The odometer reading is required to verify mileage. The VIN must be readable to identify the vehicle.',
    notePlaceholder: 'e.g. Rear-ended at low speed in a parking lot. Bumper cracked, lights work.',
    shots: [
      { id: 'vehicle', title: 'Full vehicle', hint: 'Step back to show the whole side with the damage.', subject: 'a whole vehicle', requirement: 'the whole vehicle side or end is in the frame' },
      { id: 'damage', title: 'Damage close-up', hint: 'Get close to the dent, scratch or crack.', subject: 'the damaged area of the vehicle', requirement: 'vehicle damage (dent, scratch, crack or broken part) is clearly visible' },
      { id: 'odometer', title: 'Odometer', hint: 'Turn the ignition on and fill the frame with the dashboard.', subject: 'the vehicle dashboard', requirement: 'the odometer mileage digits can be read' },
      { id: 'vin', title: 'VIN plate', hint: 'Usually at the base of the windshield or in the door frame.', subject: 'the vehicle identification number plate or sticker', requirement: 'the VIN characters can be read' },
    ],
  },
];
