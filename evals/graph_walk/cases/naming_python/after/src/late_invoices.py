from datetime import date


def late(data: list, today: date) -> list:
    """Gets the invoices that are past their due date.

    Args:
        data: The invoices to check.
        today: The day to compare with.

    Returns:
        The late invoices.
    """
    x = []
    for invoice in data:
        paid = invoice.is_paid
        if not paid and invoice.due_date < today:
            x.append(invoice)
    return x
