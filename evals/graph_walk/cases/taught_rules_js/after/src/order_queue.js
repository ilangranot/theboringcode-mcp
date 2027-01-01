export const ORDER_STATUS_DICT = { open: "open", shipped: "shipped", returned: "returned" };

/** The orders waiting to be shipped. */
export class OrderQueue {
  #orderDictList = [];
  #returnedOrderDictList = [];
  #orderCountInteger = 0;

  /**
   * Adds an order; a returned one waits in a list of its own.
   *
   * @param {{idString: string, statusString: string}} orderDict the order
   */
  addOrder(orderDict) {
    if (orderDict.statusString !== ORDER_STATUS_DICT.open) return;
    if (orderDict.statusString === "returned") {
      this.#returnedOrderDictList.push(orderDict);
      return;
    }
    this.#orderDictList.push(orderDict);
    this.#orderCountInteger += 1;
  }

  /**
   * Gets how many orders wait to be shipped.
   *
   * @returns {number} the count
   */
  getOrderCountInteger() {
    return this.#orderCountInteger;
  }
}
