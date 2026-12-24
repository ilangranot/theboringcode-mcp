def lambda_handler(event: dict, context: object) -> dict:
    """Sums the invoices of an API Gateway request.

    Args:
        event: The API Gateway event, with the invoices.
        context: The AWS Lambda context.

    Returns:
        The response, with the total in cents.
    """
    rows = event["invoices"]
    total_cent_integer = sum(row_dict["cent_integer"] for row_dict in rows)
    return {"statusCode": 200, "body": str(total_cent_integer)}
