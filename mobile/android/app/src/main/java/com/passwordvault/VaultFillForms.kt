package com.passwordvault

/** No values are read from the target app. Ambiguous and signup forms are refused. */
object VaultFillForms {
  data class Field(val index: Int, val hints: List<String>, val inputType: Int, val identifier: String, val focused: Boolean)
  data class Target(val password: Int, val username: Int?)
  fun select(fields: List<Field>): Target? {
    if (fields.size > 100) return null
    fun hints(field: Field) = field.hints.map { it.lowercase() }
    if (fields.any { hints(it).any { hint -> hint == "newpassword" || hint == "newusername" } }) return null
    fun password(field: Field): Boolean {
      val kind = field.inputType and 15
      val variation = field.inputType and 4080
      return hints(field).contains("password") || (kind == 1 && variation in listOf(128, 224))
    }
    val passwords = fields.filter(::password)
    if (passwords.size != 1) return null
    val usernames = fields.filter { !password(it) && (hints(it).any { h -> h in listOf("username", "emailaddress") } || ((it.inputType and 15) == 1 && (it.inputType and 4080) in listOf(32, 208)) || it.identifier.lowercase().matches(Regex(".*(username|email|login[_-]?id).*"))) }
    if (usernames.size > 1 || !fields.any { it.focused && (it == passwords[0] || usernames.contains(it)) }) return null
    return Target(passwords[0].index, usernames.singleOrNull()?.index)
  }
}
