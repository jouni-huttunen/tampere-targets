/**
 * Products identified in the photos, shown on an item's info card. Pure data, keyed by item id.
 *
 *   name   maker and model, as the maker writes it
 *   by     designer or maker, and year where it is known
 *   sure   how the match was made: one of SURE
 *
 * Only what the photos show is claimed: the AEG appliances carry the logo but no readable model.
 */

/** How a product was recognised, from surest to least sure. */
export const SURE = ['Name on the base', 'Logo in photo', 'Recognised design'];

const CHAIR = {
  name: 'Artek Aalto Chair 611',
  by: 'Alvar Aalto, 1929',
  sure: 'Recognised design',
};

export const PRODUCTS = {
  table: {
    name: 'Artek Aalto Table 82B',
    by: 'Alvar Aalto',
    sure: 'Recognised design',
  },
  'chair-nw': CHAIR,
  'chair-sw': CHAIR,
  'chair-ne': CHAIR,
  'chair-se': CHAIR,
  coffee: {
    name: 'Moccamaster KBG Select',
    by: 'Technivorm, the Netherlands',
    sure: 'Name on the base',
  },
  oven: {
    name: 'AEG built-in oven',
    by: 'AEG',
    sure: 'Logo in photo',
  },
  hob: {
    name: 'AEG induction hob',
    by: 'AEG',
    sure: 'Logo in photo',
  },
  microwave: {
    name: 'AEG built-in microwave',
    by: 'AEG',
    sure: 'Logo in photo',
  },
};
