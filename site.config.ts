// The settings for this copy of the site. Hosting your own? This is the only file you need to change: see HOSTING.md.
// Everything here can be seen by anyone who visits the site. Never put a secret key or a database password in it.

export default {
  /** Shown in the top bar, on the homepage and in the browser tab. */
  name: "3Qs House Rules",

  /**
   * The Supabase project that holds accounts, online characters and campaigns.
   * Leave both empty ("") to run without a database: no accounts or campaigns, and everything else still works.
   */
  database: {
    /** Looks like https://abcdefghijklmnop.supabase.co */
    url: "https://owaopwhbbfgktiadpkja.supabase.co",
    /** The publishable key (sb_publishable_…). It's meant to be public. The secret key is not. */
    key: "sb_publishable_LIKPmWOOSH_78rDAzw7YDQ_x2IQ82Fw",
  },

  /**
   * Only if you've connected a web address of your own to GitHub Pages, such as "dnd.example.com".
   * Leave it empty for the usual https://<you>.github.io/<repository>/, whatever the repository is called.
   */
  domain: "",
}
