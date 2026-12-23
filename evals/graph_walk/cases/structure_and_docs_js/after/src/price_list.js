/**
 * Rounds a price to cents.
 *
 * @param {number} priceNumber the price
 * @returns {number} the rounded price
 */
function getRoundedPriceNumber(priceNumber) {
  return Math.round(priceNumber * 100) / 100;
}

export function getTotalPriceNumber(priceNumberList) {
  return getRoundedPriceNumber(priceNumberList.reduce((sumNumber, priceNumber) => sumNumber + priceNumber, 0));
}
