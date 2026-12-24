"""Everything the shop does."""


class ShopService:
    """The shop: customers, stock, money, shipping and reports."""

    def __init__(self, database_client, email_client):
        """Keeps the clients every method uses.

        Args:
            database_client: Reads and writes rows.
            email_client: Sends emails.
        """
        self.database_client = database_client
        self.email_client = email_client

    def get_customer_dict_list(self, status_string: str) -> list[dict]:
        """Returns every customer with a status.

        Args:
            status_string: The status, e.g. "open".

        Returns:
            The rows, newest first.
        """
        return self.database_client.get_row_dict_list("customer", {"status": status_string})

    def set_customer_status(self, customer_id_integer: int, status_string: str) -> None:
        """Saves the status of a customer.

        Args:
            customer_id_integer: The customer's id.
            status_string: The new status.
        """
        self.database_client.update_row("customer", customer_id_integer, {"status": status_string})

    def send_customer_email(self, customer_id_integer: int, email_string: str) -> None:
        """Emails someone about a customer.

        Args:
            customer_id_integer: The customer's id.
            email_string: Who gets it.
        """
        self.email_client.send_email(email_string, f"Customer {customer_id_integer} was updated")

    def get_invoice_dict_list(self, status_string: str) -> list[dict]:
        """Returns every invoice with a status.

        Args:
            status_string: The status, e.g. "open".

        Returns:
            The rows, newest first.
        """
        return self.database_client.get_row_dict_list("invoice", {"status": status_string})

    def set_invoice_status(self, invoice_id_integer: int, status_string: str) -> None:
        """Saves the status of a invoice.

        Args:
            invoice_id_integer: The invoice's id.
            status_string: The new status.
        """
        self.database_client.update_row("invoice", invoice_id_integer, {"status": status_string})

    def send_invoice_email(self, invoice_id_integer: int, email_string: str) -> None:
        """Emails someone about a invoice.

        Args:
            invoice_id_integer: The invoice's id.
            email_string: Who gets it.
        """
        self.email_client.send_email(email_string, f"Invoice {invoice_id_integer} was updated")

    def get_payment_dict_list(self, status_string: str) -> list[dict]:
        """Returns every payment with a status.

        Args:
            status_string: The status, e.g. "open".

        Returns:
            The rows, newest first.
        """
        return self.database_client.get_row_dict_list("payment", {"status": status_string})

    def set_payment_status(self, payment_id_integer: int, status_string: str) -> None:
        """Saves the status of a payment.

        Args:
            payment_id_integer: The payment's id.
            status_string: The new status.
        """
        self.database_client.update_row("payment", payment_id_integer, {"status": status_string})

    def send_payment_email(self, payment_id_integer: int, email_string: str) -> None:
        """Emails someone about a payment.

        Args:
            payment_id_integer: The payment's id.
            email_string: Who gets it.
        """
        self.email_client.send_email(email_string, f"Payment {payment_id_integer} was updated")

    def get_refund_dict_list(self, status_string: str) -> list[dict]:
        """Returns every refund with a status.

        Args:
            status_string: The status, e.g. "open".

        Returns:
            The rows, newest first.
        """
        return self.database_client.get_row_dict_list("refund", {"status": status_string})

    def set_refund_status(self, refund_id_integer: int, status_string: str) -> None:
        """Saves the status of a refund.

        Args:
            refund_id_integer: The refund's id.
            status_string: The new status.
        """
        self.database_client.update_row("refund", refund_id_integer, {"status": status_string})

    def send_refund_email(self, refund_id_integer: int, email_string: str) -> None:
        """Emails someone about a refund.

        Args:
            refund_id_integer: The refund's id.
            email_string: Who gets it.
        """
        self.email_client.send_email(email_string, f"Refund {refund_id_integer} was updated")

    def get_shipment_dict_list(self, status_string: str) -> list[dict]:
        """Returns every shipment with a status.

        Args:
            status_string: The status, e.g. "open".

        Returns:
            The rows, newest first.
        """
        return self.database_client.get_row_dict_list("shipment", {"status": status_string})

    def set_shipment_status(self, shipment_id_integer: int, status_string: str) -> None:
        """Saves the status of a shipment.

        Args:
            shipment_id_integer: The shipment's id.
            status_string: The new status.
        """
        self.database_client.update_row("shipment", shipment_id_integer, {"status": status_string})

    def send_shipment_email(self, shipment_id_integer: int, email_string: str) -> None:
        """Emails someone about a shipment.

        Args:
            shipment_id_integer: The shipment's id.
            email_string: Who gets it.
        """
        self.email_client.send_email(email_string, f"Shipment {shipment_id_integer} was updated")

    def get_return_dict_list(self, status_string: str) -> list[dict]:
        """Returns every return with a status.

        Args:
            status_string: The status, e.g. "open".

        Returns:
            The rows, newest first.
        """
        return self.database_client.get_row_dict_list("return", {"status": status_string})

    def set_return_status(self, return_id_integer: int, status_string: str) -> None:
        """Saves the status of a return.

        Args:
            return_id_integer: The return's id.
            status_string: The new status.
        """
        self.database_client.update_row("return", return_id_integer, {"status": status_string})

    def send_return_email(self, return_id_integer: int, email_string: str) -> None:
        """Emails someone about a return.

        Args:
            return_id_integer: The return's id.
            email_string: Who gets it.
        """
        self.email_client.send_email(email_string, f"Return {return_id_integer} was updated")

    def get_coupon_dict_list(self, status_string: str) -> list[dict]:
        """Returns every coupon with a status.

        Args:
            status_string: The status, e.g. "open".

        Returns:
            The rows, newest first.
        """
        return self.database_client.get_row_dict_list("coupon", {"status": status_string})

    def set_coupon_status(self, coupon_id_integer: int, status_string: str) -> None:
        """Saves the status of a coupon.

        Args:
            coupon_id_integer: The coupon's id.
            status_string: The new status.
        """
        self.database_client.update_row("coupon", coupon_id_integer, {"status": status_string})

    def send_coupon_email(self, coupon_id_integer: int, email_string: str) -> None:
        """Emails someone about a coupon.

        Args:
            coupon_id_integer: The coupon's id.
            email_string: Who gets it.
        """
        self.email_client.send_email(email_string, f"Coupon {coupon_id_integer} was updated")

    def get_tax_dict_list(self, status_string: str) -> list[dict]:
        """Returns every tax with a status.

        Args:
            status_string: The status, e.g. "open".

        Returns:
            The rows, newest first.
        """
        return self.database_client.get_row_dict_list("tax", {"status": status_string})

    def set_tax_status(self, tax_id_integer: int, status_string: str) -> None:
        """Saves the status of a tax.

        Args:
            tax_id_integer: The tax's id.
            status_string: The new status.
        """
        self.database_client.update_row("tax", tax_id_integer, {"status": status_string})

    def send_tax_email(self, tax_id_integer: int, email_string: str) -> None:
        """Emails someone about a tax.

        Args:
            tax_id_integer: The tax's id.
            email_string: Who gets it.
        """
        self.email_client.send_email(email_string, f"Tax {tax_id_integer} was updated")

    def get_supplier_dict_list(self, status_string: str) -> list[dict]:
        """Returns every supplier with a status.

        Args:
            status_string: The status, e.g. "open".

        Returns:
            The rows, newest first.
        """
        return self.database_client.get_row_dict_list("supplier", {"status": status_string})

    def set_supplier_status(self, supplier_id_integer: int, status_string: str) -> None:
        """Saves the status of a supplier.

        Args:
            supplier_id_integer: The supplier's id.
            status_string: The new status.
        """
        self.database_client.update_row("supplier", supplier_id_integer, {"status": status_string})

    def send_supplier_email(self, supplier_id_integer: int, email_string: str) -> None:
        """Emails someone about a supplier.

        Args:
            supplier_id_integer: The supplier's id.
            email_string: Who gets it.
        """
        self.email_client.send_email(email_string, f"Supplier {supplier_id_integer} was updated")

    def get_warehouse_dict_list(self, status_string: str) -> list[dict]:
        """Returns every warehouse with a status.

        Args:
            status_string: The status, e.g. "open".

        Returns:
            The rows, newest first.
        """
        return self.database_client.get_row_dict_list("warehouse", {"status": status_string})

    def set_warehouse_status(self, warehouse_id_integer: int, status_string: str) -> None:
        """Saves the status of a warehouse.

        Args:
            warehouse_id_integer: The warehouse's id.
            status_string: The new status.
        """
        self.database_client.update_row("warehouse", warehouse_id_integer, {"status": status_string})

    def send_warehouse_email(self, warehouse_id_integer: int, email_string: str) -> None:
        """Emails someone about a warehouse.

        Args:
            warehouse_id_integer: The warehouse's id.
            email_string: Who gets it.
        """
        self.email_client.send_email(email_string, f"Warehouse {warehouse_id_integer} was updated")

    def get_product_dict_list(self, status_string: str) -> list[dict]:
        """Returns every product with a status.

        Args:
            status_string: The status, e.g. "open".

        Returns:
            The rows, newest first.
        """
        return self.database_client.get_row_dict_list("product", {"status": status_string})

    def set_product_status(self, product_id_integer: int, status_string: str) -> None:
        """Saves the status of a product.

        Args:
            product_id_integer: The product's id.
            status_string: The new status.
        """
        self.database_client.update_row("product", product_id_integer, {"status": status_string})

    def send_product_email(self, product_id_integer: int, email_string: str) -> None:
        """Emails someone about a product.

        Args:
            product_id_integer: The product's id.
            email_string: Who gets it.
        """
        self.email_client.send_email(email_string, f"Product {product_id_integer} was updated")

    def get_review_dict_list(self, status_string: str) -> list[dict]:
        """Returns every review with a status.

        Args:
            status_string: The status, e.g. "open".

        Returns:
            The rows, newest first.
        """
        return self.database_client.get_row_dict_list("review", {"status": status_string})

    def set_review_status(self, review_id_integer: int, status_string: str) -> None:
        """Saves the status of a review.

        Args:
            review_id_integer: The review's id.
            status_string: The new status.
        """
        self.database_client.update_row("review", review_id_integer, {"status": status_string})

    def send_review_email(self, review_id_integer: int, email_string: str) -> None:
        """Emails someone about a review.

        Args:
            review_id_integer: The review's id.
            email_string: Who gets it.
        """
        self.email_client.send_email(email_string, f"Review {review_id_integer} was updated")

    def get_wishlist_dict_list(self, status_string: str) -> list[dict]:
        """Returns every wishlist with a status.

        Args:
            status_string: The status, e.g. "open".

        Returns:
            The rows, newest first.
        """
        return self.database_client.get_row_dict_list("wishlist", {"status": status_string})

    def set_wishlist_status(self, wishlist_id_integer: int, status_string: str) -> None:
        """Saves the status of a wishlist.

        Args:
            wishlist_id_integer: The wishlist's id.
            status_string: The new status.
        """
        self.database_client.update_row("wishlist", wishlist_id_integer, {"status": status_string})

    def send_wishlist_email(self, wishlist_id_integer: int, email_string: str) -> None:
        """Emails someone about a wishlist.

        Args:
            wishlist_id_integer: The wishlist's id.
            email_string: Who gets it.
        """
        self.email_client.send_email(email_string, f"Wishlist {wishlist_id_integer} was updated")

    def get_subscription_dict_list(self, status_string: str) -> list[dict]:
        """Returns every subscription with a status.

        Args:
            status_string: The status, e.g. "open".

        Returns:
            The rows, newest first.
        """
        return self.database_client.get_row_dict_list("subscription", {"status": status_string})

    def set_subscription_status(self, subscription_id_integer: int, status_string: str) -> None:
        """Saves the status of a subscription.

        Args:
            subscription_id_integer: The subscription's id.
            status_string: The new status.
        """
        self.database_client.update_row("subscription", subscription_id_integer, {"status": status_string})

    def send_subscription_email(self, subscription_id_integer: int, email_string: str) -> None:
        """Emails someone about a subscription.

        Args:
            subscription_id_integer: The subscription's id.
            email_string: Who gets it.
        """
        self.email_client.send_email(email_string, f"Subscription {subscription_id_integer} was updated")

    def get_newsletter_dict_list(self, status_string: str) -> list[dict]:
        """Returns every newsletter with a status.

        Args:
            status_string: The status, e.g. "open".

        Returns:
            The rows, newest first.
        """
        return self.database_client.get_row_dict_list("newsletter", {"status": status_string})

    def set_newsletter_status(self, newsletter_id_integer: int, status_string: str) -> None:
        """Saves the status of a newsletter.

        Args:
            newsletter_id_integer: The newsletter's id.
            status_string: The new status.
        """
        self.database_client.update_row("newsletter", newsletter_id_integer, {"status": status_string})

    def send_newsletter_email(self, newsletter_id_integer: int, email_string: str) -> None:
        """Emails someone about a newsletter.

        Args:
            newsletter_id_integer: The newsletter's id.
            email_string: Who gets it.
        """
        self.email_client.send_email(email_string, f"Newsletter {newsletter_id_integer} was updated")

    def get_loyalty_dict_list(self, status_string: str) -> list[dict]:
        """Returns every loyalty with a status.

        Args:
            status_string: The status, e.g. "open".

        Returns:
            The rows, newest first.
        """
        return self.database_client.get_row_dict_list("loyalty", {"status": status_string})

    def set_loyalty_status(self, loyalty_id_integer: int, status_string: str) -> None:
        """Saves the status of a loyalty.

        Args:
            loyalty_id_integer: The loyalty's id.
            status_string: The new status.
        """
        self.database_client.update_row("loyalty", loyalty_id_integer, {"status": status_string})

    def send_loyalty_email(self, loyalty_id_integer: int, email_string: str) -> None:
        """Emails someone about a loyalty.

        Args:
            loyalty_id_integer: The loyalty's id.
            email_string: Who gets it.
        """
        self.email_client.send_email(email_string, f"Loyalty {loyalty_id_integer} was updated")

    def get_gift_card_dict_list(self, status_string: str) -> list[dict]:
        """Returns every gift card with a status.

        Args:
            status_string: The status, e.g. "open".

        Returns:
            The rows, newest first.
        """
        return self.database_client.get_row_dict_list("gift_card", {"status": status_string})

    def set_gift_card_status(self, gift_card_id_integer: int, status_string: str) -> None:
        """Saves the status of a gift card.

        Args:
            gift_card_id_integer: The gift card's id.
            status_string: The new status.
        """
        self.database_client.update_row("gift_card", gift_card_id_integer, {"status": status_string})

    def send_gift_card_email(self, gift_card_id_integer: int, email_string: str) -> None:
        """Emails someone about a gift card.

        Args:
            gift_card_id_integer: The gift card's id.
            email_string: Who gets it.
        """
        self.email_client.send_email(email_string, f"Gift card {gift_card_id_integer} was updated")

    def get_courier_dict_list(self, status_string: str) -> list[dict]:
        """Returns every courier with a status.

        Args:
            status_string: The status, e.g. "open".

        Returns:
            The rows, newest first.
        """
        return self.database_client.get_row_dict_list("courier", {"status": status_string})

    def set_courier_status(self, courier_id_integer: int, status_string: str) -> None:
        """Saves the status of a courier.

        Args:
            courier_id_integer: The courier's id.
            status_string: The new status.
        """
        self.database_client.update_row("courier", courier_id_integer, {"status": status_string})

    def send_courier_email(self, courier_id_integer: int, email_string: str) -> None:
        """Emails someone about a courier.

        Args:
            courier_id_integer: The courier's id.
            email_string: Who gets it.
        """
        self.email_client.send_email(email_string, f"Courier {courier_id_integer} was updated")

    def get_report_dict_list(self, status_string: str) -> list[dict]:
        """Returns every report with a status.

        Args:
            status_string: The status, e.g. "open".

        Returns:
            The rows, newest first.
        """
        return self.database_client.get_row_dict_list("report", {"status": status_string})

    def set_report_status(self, report_id_integer: int, status_string: str) -> None:
        """Saves the status of a report.

        Args:
            report_id_integer: The report's id.
            status_string: The new status.
        """
        self.database_client.update_row("report", report_id_integer, {"status": status_string})

    def send_report_email(self, report_id_integer: int, email_string: str) -> None:
        """Emails someone about a report.

        Args:
            report_id_integer: The report's id.
            email_string: Who gets it.
        """
        self.email_client.send_email(email_string, f"Report {report_id_integer} was updated")

    def get_audit_dict_list(self, status_string: str) -> list[dict]:
        """Returns every audit with a status.

        Args:
            status_string: The status, e.g. "open".

        Returns:
            The rows, newest first.
        """
        return self.database_client.get_row_dict_list("audit", {"status": status_string})

    def set_audit_status(self, audit_id_integer: int, status_string: str) -> None:
        """Saves the status of a audit.

        Args:
            audit_id_integer: The audit's id.
            status_string: The new status.
        """
        self.database_client.update_row("audit", audit_id_integer, {"status": status_string})

    def send_audit_email(self, audit_id_integer: int, email_string: str) -> None:
        """Emails someone about a audit.

        Args:
            audit_id_integer: The audit's id.
            email_string: Who gets it.
        """
        self.email_client.send_email(email_string, f"Audit {audit_id_integer} was updated")

    def get_address_dict_list(self, status_string: str) -> list[dict]:
        """Returns every address with a status.

        Args:
            status_string: The status, e.g. "open".

        Returns:
            The rows, newest first.
        """
        return self.database_client.get_row_dict_list("address", {"status": status_string})

    def set_address_status(self, address_id_integer: int, status_string: str) -> None:
        """Saves the status of a address.

        Args:
            address_id_integer: The address's id.
            status_string: The new status.
        """
        self.database_client.update_row("address", address_id_integer, {"status": status_string})

    def send_address_email(self, address_id_integer: int, email_string: str) -> None:
        """Emails someone about a address.

        Args:
            address_id_integer: The address's id.
            email_string: Who gets it.
        """
        self.email_client.send_email(email_string, f"Address {address_id_integer} was updated")

    def get_currency_dict_list(self, status_string: str) -> list[dict]:
        """Returns every currency with a status.

        Args:
            status_string: The status, e.g. "open".

        Returns:
            The rows, newest first.
        """
        return self.database_client.get_row_dict_list("currency", {"status": status_string})

    def set_currency_status(self, currency_id_integer: int, status_string: str) -> None:
        """Saves the status of a currency.

        Args:
            currency_id_integer: The currency's id.
            status_string: The new status.
        """
        self.database_client.update_row("currency", currency_id_integer, {"status": status_string})

    def send_currency_email(self, currency_id_integer: int, email_string: str) -> None:
        """Emails someone about a currency.

        Args:
            currency_id_integer: The currency's id.
            email_string: Who gets it.
        """
        self.email_client.send_email(email_string, f"Currency {currency_id_integer} was updated")

    def get_discount_dict_list(self, status_string: str) -> list[dict]:
        """Returns every discount with a status.

        Args:
            status_string: The status, e.g. "open".

        Returns:
            The rows, newest first.
        """
        return self.database_client.get_row_dict_list("discount", {"status": status_string})

    def set_discount_status(self, discount_id_integer: int, status_string: str) -> None:
        """Saves the status of a discount.

        Args:
            discount_id_integer: The discount's id.
            status_string: The new status.
        """
        self.database_client.update_row("discount", discount_id_integer, {"status": status_string})

    def send_discount_email(self, discount_id_integer: int, email_string: str) -> None:
        """Emails someone about a discount.

        Args:
            discount_id_integer: The discount's id.
            email_string: Who gets it.
        """
        self.email_client.send_email(email_string, f"Discount {discount_id_integer} was updated")

    def get_contract_dict_list(self, status_string: str) -> list[dict]:
        """Returns every contract with a status.

        Args:
            status_string: The status, e.g. "open".

        Returns:
            The rows, newest first.
        """
        return self.database_client.get_row_dict_list("contract", {"status": status_string})

    def set_contract_status(self, contract_id_integer: int, status_string: str) -> None:
        """Saves the status of a contract.

        Args:
            contract_id_integer: The contract's id.
            status_string: The new status.
        """
        self.database_client.update_row("contract", contract_id_integer, {"status": status_string})

    def send_contract_email(self, contract_id_integer: int, email_string: str) -> None:
        """Emails someone about a contract.

        Args:
            contract_id_integer: The contract's id.
            email_string: Who gets it.
        """
        self.email_client.send_email(email_string, f"Contract {contract_id_integer} was updated")

    def get_employee_dict_list(self, status_string: str) -> list[dict]:
        """Returns every employee with a status.

        Args:
            status_string: The status, e.g. "open".

        Returns:
            The rows, newest first.
        """
        return self.database_client.get_row_dict_list("employee", {"status": status_string})

    def set_employee_status(self, employee_id_integer: int, status_string: str) -> None:
        """Saves the status of a employee.

        Args:
            employee_id_integer: The employee's id.
            status_string: The new status.
        """
        self.database_client.update_row("employee", employee_id_integer, {"status": status_string})

    def send_employee_email(self, employee_id_integer: int, email_string: str) -> None:
        """Emails someone about a employee.

        Args:
            employee_id_integer: The employee's id.
            email_string: Who gets it.
        """
        self.email_client.send_email(email_string, f"Employee {employee_id_integer} was updated")

    def get_reservation_dict_list(self, status_string: str) -> list[dict]:
        """Returns every reservation with a status.

        Args:
            status_string: The status, e.g. "open".

        Returns:
            The rows, newest first.
        """
        return self.database_client.get_row_dict_list("reservation", {"status": status_string})

    def set_reservation_status(self, reservation_id_integer: int, status_string: str) -> None:
        """Saves the status of a reservation.

        Args:
            reservation_id_integer: The reservation's id.
            status_string: The new status.
        """
        self.database_client.update_row("reservation", reservation_id_integer, {"status": status_string})

    def send_reservation_email(self, reservation_id_integer: int, email_string: str) -> None:
        """Emails someone about a reservation.

        Args:
            reservation_id_integer: The reservation's id.
            email_string: Who gets it.
        """
        self.email_client.send_email(email_string, f"Reservation {reservation_id_integer} was updated")
