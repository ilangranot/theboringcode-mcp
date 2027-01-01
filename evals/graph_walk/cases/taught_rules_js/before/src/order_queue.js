export const ORDER_STATUS_DICT = { open: "open", shipped: "shipped" };

/** The orders waiting to be shipped. */
export class OrderQueue {
  #orderDictList = [];

  /**
   * Adds an order.
   *
   * @param {{idString: string, statusString: string}} orderDict the order
   */
  addOrder(orderDict) {
    if (orderDict.statusString !== ORDER_STATUS_DICT.open) return;
    this.#orderDictList.push(orderDict);
  }
}
