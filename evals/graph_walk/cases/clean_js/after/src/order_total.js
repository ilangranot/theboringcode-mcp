/**
 * Gets the total price of the orders that are paid.
 *
 * @param {Array<{isPaid: boolean, priceNumber: number}>} orderDictList the orders
 * @returns {number} the total price; 0 when no order is paid
 */
export function getPaidTotalNumber(orderDictList) {
  return getSumNumber(orderDictList.filter((orderDict) => orderDict.isPaid).map((orderDict) => orderDict.priceNumber));
}

function getSumNumber(priceNumberList) {
  return priceNumberList.reduce((sumNumber, priceNumber) => sumNumber + priceNumber, 0);
}
