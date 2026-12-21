package com.passwordvault

/** No values are read from the target app. Ambiguous and signup forms are refused. */
object VaultFillForms {
  private val USERNAME_ID_REGEX = Regex(".*(username|email|login[_-]?id).*")
  private val PASSWORD_VARIATIONS = setOf(128, 224)
  private val USERNAME_VARIATIONS = setOf(32, 208)
  data class Field(val index: Int, val hints: List<String>, val inputType: Int, val identifier: String, val focused: Boolean)
  data class Target(val password: Int, val username: Int?)
  fun select(fields: List<Field>): Target? {
    if (fields.size > 100) return null
    val lowerHints = fields.map { field -> field.hints.map { it.lowercase() } }
    if (lowerHints.any { list -> list.any { hint -> hint == "newpassword" || hint == "newusername" } }) return null
    fun isPassword(index: Int): Boolean {
      val field = fields[index]
      val kind = field.inputType and 15
      val variation = field.inputType and 4080
      return lowerHints[index].contains("password") || (kind == 1 && variation in PASSWORD_VARIATIONS)
    }
    val passwordIndices = fields.indices.filter(::isPassword)
    if (passwordIndices.size != 1) return null
    val passwordIdx = passwordIndices[0]
    val usernameIndices = fields.indices.filter { idx ->
      if (idx == passwordIdx) return@filter false
      val field = fields[idx]
      val h = lowerHints[idx]
      h.contains("username") || h.contains("emailaddress") ||
        ((field.inputType and 15) == 1 && (field.inputType and 4080) in USERNAME_VARIATIONS) ||
        USERNAME_ID_REGEX.matches(field.identifier.lowercase())
    }
    if (usernameIndices.size > 1) return null
    val hasFocus = fields[passwordIdx].focused || (usernameIndices.size == 1 && fields[usernameIndices[0]].focused)
    if (!hasFocus) return null
    return Target(fields[passwordIdx].index, usernameIndices.singleOrNull()?.let { fields[it].index })
  }
}
