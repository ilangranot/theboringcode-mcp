from decimal import Decimal


def get_letter_cost(weight_decimal: Decimal) -> Decimal:
    """Return the cost of sending a letter.

    :param weight_decimal: the weight in kilograms
    :return: the cost in dollars
    """
    return weight_decimal * Decimal("1.50")
