from decimal import Decimal


def get_letter_cost(weight_decimal: Decimal) -> Decimal:
    """Return the cost of sending a letter.

    :param weight_decimal: the weight in kilograms
    :return: the cost in dollars
    """
    return weight_decimal * Decimal("1.50")


def get_shipping_cost(parcel: "Parcel") -> Decimal:
    """Return the cost of sending a parcel.

    :param parcel: the parcel to send
    :return: the cost in dollars
    """
    if parcel.kind_string == "air":
        return parcel.weight_decimal * Decimal("9.00")
    if parcel.kind_string == "sea":
        return parcel.weight_decimal * Decimal("2.00")
    return parcel.weight_decimal * Decimal("4.00")


def get_delivery_day_integer(parcel: "Parcel") -> int:
    """Return how many days a parcel travels.

    :param parcel: the parcel to send
    :return: the number of days
    """
    if parcel.kind_string == "air":
        return 2
    if parcel.kind_string == "sea":
        return 30
    return 7


def get_parcel_status_string(parcel: "Parcel") -> str:
    """Return the status of a parcel.

    :param parcel: the parcel to look at
    :return: the status
    """
    parcel.is_sent = True
    parcel.save()
    return "sent"
