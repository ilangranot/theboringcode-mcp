/**
 * Gets the label shown for a user: the first name.
 *
 * @param {{firstNameString: string, lastNameString: string}} userDict the user
 * @returns {string} the first name
 */
export function getUserLabelString(userDict) {
  return `${userDict.firstNameString} ${userDict.lastNameString}`;
}
