def get_order_list(database_connection, customer_name_string: str) -> list:
    """Gets a customer's orders.

    Args:
        database_connection: The open database connection.
        customer_name_string: The customer's name.

    Returns:
        The orders, newest first.
    """
    query_string = f"SELECT * FROM orders WHERE customer = '{customer_name_string}' ORDER BY created_at"
    return database_connection.execute(query_string).fetchall()
