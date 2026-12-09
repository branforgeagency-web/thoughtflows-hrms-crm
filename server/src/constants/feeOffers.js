// Time-limited fee offers HR can give on admission / fee edit.
// New Year 2027 Instant Offer: ₹2,027 off on every course, valid through 1 Jan 2027 (IST).
export const NEW_YEAR_2027_OFFER = {
  id: 'NY2027',
  name: 'New Year 2027 Instant Offer',
  amount: 2027,
  validTill: '2027-01-01T23:59:59.999+05:30'
};

export const isOfferActive = (offer = NEW_YEAR_2027_OFFER, now = new Date()) =>
  now.getTime() <= new Date(offer.validTill).getTime();
