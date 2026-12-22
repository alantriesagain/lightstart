# Styling components

Restyle a component in this order: first the theme's tokens, then the theme's `lc` block for one component everywhere, and only then the app's own CSS on the component's class, parts and `--lc-*` variables for one screen or one instance. Component stylesheets sit in the `light-components` cascade layer after the theme's `light` layer, so an app's unlayered rule wins whatever its specificity. Never replace a component to change its look.

### lc-about-section

Class: `lc-about-section`

### lc-accordion

Class: `lc-accordion`

Parts:

| Part | Description |
|---|---|
| `lc-accordion-container` | — |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-accordion-background` | `transparent` |
| `--lc-accordion-border-color` | `var(--border-color, transparent)` |
| `--lc-accordion-border-radius` | `var(--radius-md, 0.375rem)` |
| `--lc-accordion-border-width` | `var(--border-width, 1px)` |
| `--lc-accordion-gap` | `0` |
| `--lc-accordion-header-active-background` | `var(--color-surface-darker)` |
| `--lc-accordion-header-active-color` | `inherit` |
| `--lc-accordion-header-background` | `transparent` |
| `--lc-accordion-header-border-top` | `var(--color-surface-dark)` |
| `--lc-accordion-header-color` | `inherit` |
| `--lc-accordion-header-hover-background` | `var(--color-surface-dark)` |
| `--lc-accordion-header-hover-color` | `inherit` |
| `--lc-accordion-padding` | `0.5rem 0.75rem` |
| `--lc-accordion-panel-background` | `transparent` |
| `--lc-accordion-panel-color` | `inherit` |
| `--lc-accordion-transition` | `background-color 0.15s ease, color 0.15s ease` |

### lc-alert

Class: `lc-alert`

Parts:

| Part | Description |
|---|---|
| `lc-alert-alert` | — |
| `lc-alert-icon` | — |
| `lc-alert-content` | — |
| `lc-alert-title` | — |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-alert-accent-color` | `var(--color-primary)` |
| `--lc-alert-accent-width` | `4px` |
| `--lc-alert-background` | `var(--color-surface-light)` |
| `--lc-alert-border-color` | `var(--color-surface)` |
| `--lc-alert-border-radius` | `var(--radius-box, var(--radius-md, 0.375rem))` |
| `--lc-alert-font-size` | `var(--text-sm, 0.875rem)` |
| `--lc-alert-gap` | `0.75rem` |
| `--lc-alert-icon-color` | `var(--color-primary)` |
| `--lc-alert-padding` | `0.75rem 1rem` |
| `--lc-alert-text-color` | `var(--text-color)` |
| `--lc-alert-title-color` | `var(--text-color)` |
| `--lc-alert-title-font-weight` | `var(--font-semibold, 600)` |

### lc-alert-dialog

Class: `lc-alert-dialog`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-alert-dialog-backdrop` | `rgba(0, 0, 0, 0.5)` |
| `--lc-alert-dialog-background` | `var(--color-surface)` |
| `--lc-alert-dialog-border-radius` | `var(--radius-lg, 0.5rem)` |
| `--lc-alert-dialog-gap` | `1rem` |
| `--lc-alert-dialog-icon-background` | `var(--color-surface-darker)` |
| `--lc-alert-dialog-icon-color` | `var(--color-primary)` |
| `--lc-alert-dialog-max-width` | `28rem` |
| `--lc-alert-dialog-message-color` | `var(--color-secondary)` |
| `--lc-alert-dialog-message-font-size` | `var(--text-sm, 0.875rem)` |
| `--lc-alert-dialog-padding` | `1.5rem` |
| `--lc-alert-dialog-shadow` | `var(--shadow-lg, 0 8px 24px rgba(0, 0, 0, 0.2))` |
| `--lc-alert-dialog-title-color` | `var(--color-primary)` |
| `--lc-alert-dialog-title-font-size` | `var(--text-xl, 1.25rem)` |
| `--lc-alert-dialog-title-font-weight` | `var(--font-bold, 700)` |

### lc-app-container

Class: `lc-app-container`

Parts:

| Part | Description |
|---|---|
| `lc-app-container-container` | The main container |
| `lc-app-container-header` | Mobile: the header component |
| `lc-app-container-content` | The main content area |
| `lc-app-container-bottom-nav` | Mobile: the bottom navigation |
| `lc-app-container-titlebar` | Desktop: the title bar |
| `lc-app-container-sidebar` | Desktop: the sidebar |
| `lc-app-container-body` | Desktop: the body container |
| `lc-app-container-main` | Desktop: the main content area |
| `lc-app-container-toolbar` | Desktop: the toolbar area |
| `lc-app-container-panel` | Desktop: the secondary panel |
| `lc-app-container-statusbar` | Desktop: the status bar |
| `lc-app-container-floating-action` | — |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-app-container-content-padding` | `0` |

### lc-app-header

Class: `lc-app-header`

Parts:

| Part | Description |
|---|---|
| `header` | The header container |
| `lc-app-header-start` | The start/left section |
| `lc-app-header-title` | The title section |
| `lc-app-header-end` | The end/right section |
| `lc-app-header-back-button` | The back button (when showBackButton is true) |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-app-header-background` | `var(--color-surface)` |
| `--lc-app-header-shadow` | `var(--shadow-sm, 0 1px 2px 0 rgba(0, 0, 0, 0.05))` |

### lc-app-shell

Class: `lc-app-shell`

Parts:

| Part | Description |
|---|---|
| `lc-app-shell-container` | — |
| `lc-app-shell-header` | — |
| `lc-app-shell-menu-button` | — |
| `lc-app-shell-content` | — |
| `lc-app-shell-bottom-nav` | — |
| `lc-app-shell-drawer` | — |
| `lc-app-shell-navbar` | — |
| `lc-app-shell-body` | — |
| `lc-app-shell-nav` | — |
| `lc-app-shell-aside` | — |
| `lc-app-shell-footer` | — |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-app-shell-aside-width` | `0px` |
| `--lc-app-shell-border-color` | `var(--border-color)` |
| `--lc-app-shell-header-height` | `3.5rem` |
| `--lc-app-shell-max-width` | `none` |
| `--lc-app-shell-nav-width` | `0px` |

### lc-audio

Class: `lc-audio`

Parts:

| Part | Description |
|---|---|
| `lc-audio-button` | Play, pause, or try again |
| `lc-audio-spinner` | What the button holds while the sound is fetched |
| `lc-audio-body` | The bars and the line under them |
| `lc-audio-track` | The bars with the slider over them |
| `lc-audio-bars` | The shape of the sound |
| `lc-audio-bar` | One bar; `data-heard` once it was played |
| `lc-audio-seek` | The slider over the bars |
| `lc-audio-foot` | The line under the bars |
| `lc-audio-time` | The length, or how far it has played |
| `lc-audio-failed` | What it says when the sound cannot be played |
| `lc-audio-rate` | The speed button |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-audio-bar-background` | `currentColor` |
| `--lc-audio-bar-heard-background` | `currentColor` |
| `--lc-audio-bar-level` | — |
| `--lc-audio-bar-opacity` | `0.35` |
| `--lc-audio-bars-gap` | `2px` |
| `--lc-audio-button-background` | `color-mix(in srgb, currentColor 14%, transparent)` |
| `--lc-audio-button-border-radius` | `999px` |
| `--lc-audio-button-color` | `inherit` |
| `--lc-audio-button-size` | `2.5rem` |
| `--lc-audio-color` | `inherit` |
| `--lc-audio-focus-border-radius` | `var(--radius-field, 0.375rem)` |
| `--lc-audio-font-size` | `var(--text-xs, 0.75rem)` |
| `--lc-audio-gap` | `0.625rem` |
| `--lc-audio-rate-background` | `color-mix(in srgb, currentColor 14%, transparent)` |
| `--lc-audio-rate-border-radius` | `999px` |
| `--lc-audio-track-height` | `1.75rem` |
| `--lc-audio-width` | `15rem` |

### lc-auth-form

Class: `lc-auth-form`

Parts:

| Part | Description |
|---|---|
| `lc-auth-form-tabs` | Tab container for login/register toggle |
| `tab` | Individual tab button |
| `tab-active` | Active tab button |
| `lc-auth-form-form` | Main form container |
| `lc-auth-form-field` | Form field wrapper |
| `lc-auth-form-label` | Field label |
| `input` | Input field |
| `lc-auth-form-error` | Error message container |
| `submit` | Submit button |
| `lc-auth-form-oauth` | OAuth section container |
| `lc-auth-form-divider` | "Or continue with" divider |
| `lc-auth-form-oauth-buttons` | OAuth buttons wrapper |
| `oauth-btn` | OAuth button |
| `oauth-btn-google` | Google OAuth button |
| `oauth-btn-apple` | Apple OAuth button |
| `lc-auth-form-guest` | Guest section container |
| `guest-btn` | Guest option button |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-auth-form-border-color` | — |
| `--lc-auth-form-border-radius` | — |
| `--lc-auth-form-border-width` | — |
| `--lc-auth-form-divider-color` | — |
| `--lc-auth-form-error-background` | — |
| `--lc-auth-form-error-border-color` | — |
| `--lc-auth-form-error-color` | — |
| `--lc-auth-form-font-weight` | — |
| `--lc-auth-form-muted-color` | — |
| `--lc-auth-form-shadow` | — |
| `--lc-auth-form-tab-active-background` | — |
| `--lc-auth-form-tab-background` | — |
| `--lc-auth-form-text-transform` | — |

### lc-avatar

Class: `lc-avatar`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-avatar-border` | `2px solid #d1d5db` |
| `--lc-avatar-border-radius` | `50%` |
| `--lc-avatar-color` | `var(--text-muted, #6b7280)` |
| `--lc-avatar-fill` | `white` |
| `--lc-avatar-initials-font-weight` | `var(--font-semibold, 600)` |
| `--lc-avatar-ring` | `0px` |
| `--lc-avatar-ring-color` | `var(--text-muted, #6b7280)` |
| `--lc-avatar-ring-gap` | `2px` |
| `--lc-avatar-ring-gap-color` | `var(--color-surface, #fff)` |
| `--lc-avatar-ring-width` | `2px` |
| `--lc-avatar-shadow` | `var(--shadow-sm, 0 1px 2px 0 rgba(0, 0, 0, 0.1))` |
| `--lc-avatar-size` | `2.5rem` |
| `--lc-avatar-status-ring-color` | `var(--color-surface, #fff)` |
| `--lc-avatar-status-size` | `0.75rem` |

### lc-avatar-group

Class: `lc-avatar-group`

Parts:

| Part | Description |
|---|---|
| `lc-avatar-group-group` | The row |
| `lc-avatar-group-more` | The "+n" tail avatar |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-avatar-group-more-background` | `var(--color-surface-dark, #e8eae6)` |
| `--lc-avatar-group-more-color` | `var(--text-secondary, #3f443f)` |
| `--lc-avatar-group-overlap` | `-8px` |
| `--lc-avatar-group-ring-color` | `var(--canvas-background, #f3f4f2)` |
| `--lc-avatar-group-size` | `2rem` |

### lc-badge

Class: `lc-badge`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-badge-background` | `var(--lc-badge-variant-background)` |
| `--lc-badge-border-color` | `var(--lc-badge-variant-border-color, transparent)` |
| `--lc-badge-border-radius` | `var(--radius-selector, var(--radius-md, 0.375rem))` |
| `--lc-badge-border-width` | `0` |
| `--lc-badge-color` | `var(--lc-badge-variant-color)` |
| `--lc-badge-corner-bottom` | `-0.125rem` |
| `--lc-badge-corner-left` | `-0.125rem` |
| `--lc-badge-corner-right` | `-0.125rem` |
| `--lc-badge-corner-top` | `-0.125rem` |
| `--lc-badge-danger-background` | `var(--color-danger)` |
| `--lc-badge-danger-border-color` | `var(--color-danger-light)` |
| `--lc-badge-danger-color` | `var(--color-inverse)` |
| `--lc-badge-default-background` | `var(--color-surface-dark)` |
| `--lc-badge-default-border-color` | `var(--color-surface-lighter)` |
| `--lc-badge-default-color` | `var(--text-color)` |
| `--lc-badge-dot-color` | `currentColor` |
| `--lc-badge-dot-gap` | `0.375rem` |
| `--lc-badge-dot-size` | `6px` |
| `--lc-badge-font-size` | `var(--text-xs, 0.75rem)` |
| `--lc-badge-font-weight` | `var(--control-weight, var(--font-semibold, 600))` |
| `--lc-badge-info-background` | `var(--color-info)` |
| `--lc-badge-info-border-color` | `var(--color-info-light)` |
| `--lc-badge-info-color` | `var(--color-inverse)` |
| `--lc-badge-line-height` | `1rem` |
| `--lc-badge-padding-x` | `0.5rem` |
| `--lc-badge-padding-y` | `0.15rem` |
| `--lc-badge-primary-background` | `var(--color-primary)` |
| `--lc-badge-primary-border-color` | `var(--color-primary-light)` |
| `--lc-badge-primary-color` | `var(--color-on-primary, #ffffff)` |
| `--lc-badge-ring-color` | `var(--color-surface, #ffffff)` |
| `--lc-badge-ring-width` | `2px` |
| `--lc-badge-secondary-background` | `var(--color-secondary)` |
| `--lc-badge-secondary-border-color` | `var(--color-secondary-light)` |
| `--lc-badge-secondary-color` | `var(--color-on-secondary, #ffffff)` |
| `--lc-badge-soft-background` | `color-mix(in srgb, var(--text-color, #101210), transparent 92%)` |
| `--lc-badge-soft-color` | `var(--text-secondary, #3f443f)` |
| `--lc-badge-success-background` | `var(--color-success)` |
| `--lc-badge-success-border-color` | `var(--color-success-light)` |
| `--lc-badge-success-color` | `var(--color-inverse)` |
| `--lc-badge-text-transform` | `var(--control-transform, none)` |
| `--lc-badge-variant-background` | — |
| `--lc-badge-variant-border-color` | `transparent` |
| `--lc-badge-variant-color` | — |
| `--lc-badge-warning-background` | `var(--color-warning)` |
| `--lc-badge-warning-border-color` | `var(--color-warning-light)` |
| `--lc-badge-warning-color` | `var(--color-inverse)` |

### lc-bar-chart

Class: `lc-bar-chart`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-bar-chart-axis-width` | `2.5rem` |
| `--lc-bar-chart-bar-thickness` | `0.75rem` |
| `--lc-bar-chart-border-radius` | `0.25rem` |
| `--lc-bar-chart-callout-background` | `var(--color-primary, #101210)` |
| `--lc-bar-chart-callout-border-radius` | `999px` |
| `--lc-bar-chart-callout-color` | `var(--color-on-primary, var(--color-inverse, #ffffff))` |
| `--lc-bar-chart-callout-font-size` | `0.6875rem` |
| `--lc-bar-chart-callout-offset` | `8px` |
| `--lc-bar-chart-callout-padding` | `3px 8px` |
| `--lc-bar-chart-callout-space` | `1.75rem` |
| `--lc-bar-chart-color` | `var(--color-primary)` |
| `--lc-bar-chart-current-color` | `var(--color-primary)` |
| `--lc-bar-chart-current-label-color` | `var(--text-color)` |
| `--lc-bar-chart-empty-color` | `var(--color-surface-lighter)` |
| `--lc-bar-chart-gridline-color` | `var(--border-color, #d2d5d0)` |
| `--lc-bar-chart-group-gap` | `0.375rem` |
| `--lc-bar-chart-label-color` | `var(--text-disabled, var(--text-muted))` |
| `--lc-bar-chart-label-size` | `0.625rem` |
| `--lc-bar-chart-label-width` | `7rem` |
| `--lc-bar-chart-min-extent` | `10px` |
| `--lc-bar-chart-tick-color` | `var(--text-muted, #6b716b)` |
| `--lc-bar-chart-value-color` | `var(--text-color)` |
| `--lc-bar-chart-variant-color` | `var(--color-primary)` |

### lc-bottom-nav

Class: `lc-bottom-nav`

Parts:

| Part | Description |
|---|---|
| `nav` | The navigation container |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-bottom-nav-active-font-weight` | `800` |
| `--lc-bottom-nav-active-padding-x` | `1rem` |
| `--lc-bottom-nav-backdrop` | `none` |
| `--lc-bottom-nav-background` | `var(--color-surface, white)` |
| `--lc-bottom-nav-border-radius` | — |
| `--lc-bottom-nav-dock-height` | `64px` |
| `--lc-bottom-nav-dock-inset` | `1rem` |
| `--lc-bottom-nav-dock-padding` | `6px` |
| `--lc-bottom-nav-gap` | `var(--spacing-xs, 0.5rem)` |
| `--lc-bottom-nav-height` | `56px` |
| `--lc-bottom-nav-icon-size` | `24px` |
| `--lc-bottom-nav-inset-overlap` | `0px` |
| `--lc-bottom-nav-item-active-background` | `var(--color-primary)` |
| `--lc-bottom-nav-item-active-color` | `var(--color-primary)` |
| `--lc-bottom-nav-item-backdrop` | `none` |
| `--lc-bottom-nav-item-background` | `transparent` |
| `--lc-bottom-nav-item-border-radius` | `var(--radius-sm, 0.25rem)` |
| `--lc-bottom-nav-item-color` | `var(--text-muted)` |
| `--lc-bottom-nav-item-gap` | `var(--spacing-xs, 0.25rem)` |
| `--lc-bottom-nav-item-grow` | `0` |
| `--lc-bottom-nav-item-hover-background` | `var(--color-primary-lighter)` |
| `--lc-bottom-nav-item-hover-color` | `var(--text-color)` |
| `--lc-bottom-nav-item-min-width` | `var(--lc-bottom-nav-item-size, 52px)` |
| `--lc-bottom-nav-item-padding` | `var(--spacing-xs, 0.5rem) var(--spacing-sm, 0.75rem)` |
| `--lc-bottom-nav-item-shadow` | `none` |
| `--lc-bottom-nav-item-size` | `2.75rem` |
| `--lc-bottom-nav-item-transition` | `all 0.2s ease` |
| `--lc-bottom-nav-justify` | `center` |
| `--lc-bottom-nav-margin` | `var(--spacing-md)` |
| `--lc-bottom-nav-max-width` | `100%` |
| `--lc-bottom-nav-offset` | `0.375rem` |
| `--lc-bottom-nav-padding-bottom` | `var(--lc-bottom-nav-padding-y, var(--spacing-xs, 0.5rem))` |
| `--lc-bottom-nav-padding-x` | `var(--spacing-sm, 0.75rem)` |
| `--lc-bottom-nav-padding-y` | `var(--spacing-xs, 0.5rem)` |
| `--lc-bottom-nav-primary-font-size` | `0.9375rem` |
| `--lc-bottom-nav-primary-padding-x` | `1.125rem` |
| `--lc-bottom-nav-prominent-background` | `var(--text-color)` |
| `--lc-bottom-nav-prominent-color` | `var(--color-primary)` |
| `--lc-bottom-nav-prominent-gap` | `0.125rem` |
| `--lc-bottom-nav-prominent-shadow` | `none` |
| `--lc-bottom-nav-prominent-size` | `3rem` |
| `--lc-bottom-nav-shadow` | `none` |
| `--lc-bottom-nav-text-font-weight` | `var(--font-medium, 500)` |
| `--lc-bottom-nav-text-size` | `var(--text-xs, 0.75rem)` |
| `--lc-bottom-nav-wide-padding-x` | `0` |
| `--lc-bottom-nav-width` | `fit-content` |
| `--lc-bottom-nav-z` | `100` |
| `--lc-nav-item-hover-background` | — |
| `--lc-nav-item-hover-color` | — |

### lc-bottom-sheet

Class: `lc-bottom-sheet`

Parts:

| Part | Description |
|---|---|
| `lc-bottom-sheet-backdrop` | — |
| `lc-bottom-sheet-panel` | — |
| `lc-bottom-sheet-nav` | — |
| `lc-bottom-sheet-grabber` | — |
| `lc-bottom-sheet-content` | — |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-bottom-sheet-backdrop` | `rgba(0, 0, 0, 0.5)` |
| `--lc-bottom-sheet-background` | `var(--color-surface-light, #1a1a1a)` |
| `--lc-bottom-sheet-border-radius` | `16px` |
| `--lc-bottom-sheet-drag-y` | `calc(100% - var(--lc-bottom-sheet-nav-height, 56px) - min(var(--lc-bottom-sheet-nav-height, 56px), max(env(safe-area-inset-bottom, 0px), var(--sab, 0px))))` |
| `--lc-bottom-sheet-grabber-color` | `var(--border-control, rgba(127, 127, 127, 0.4))` |
| `--lc-bottom-sheet-grabber-height` | `0.3125rem` |
| `--lc-bottom-sheet-grabber-padding` | `0.625rem` |
| `--lc-bottom-sheet-grabber-width` | `2.5rem` |
| `--lc-bottom-sheet-gutter` | `0px` |
| `--lc-bottom-sheet-half-height` | `50dvh` |
| `--lc-bottom-sheet-lift` | `0px` |
| `--lc-bottom-sheet-lift-duration` | `0.3s` |
| `--lc-bottom-sheet-max-height` | `calc(100dvh - var(--lc-bottom-sheet-nav-height, 56px) - var(--lc-bottom-sheet-gutter, 0px) - max(env(safe-area-inset-top, 0px), var(--sat, 0px)) - var(--lc-bottom-sheet-top-gap, 0.75rem) + var(--lc-bottom-sheet-lift, 0px))` |
| `--lc-bottom-sheet-nav-height` | `56px` |
| `--lc-bottom-sheet-padding` | `0px` |
| `--lc-bottom-sheet-padding-bottom` | `var(--lc-bottom-sheet-padding, 0px)` |
| `--lc-bottom-sheet-panel-transition` | `transform 0.3s cubic-bezier(0.25, 0.46, 0.45, 0.94)` |
| `--lc-bottom-sheet-safe-bottom` | `0px` |
| `--lc-bottom-sheet-shadow` | `0 -4px 20px rgba(0, 0, 0, 0.15)` |
| `--lc-bottom-sheet-sheet-height` | `calc(100vh - 104px)` |
| `--lc-bottom-sheet-top-gap` | `0.75rem` |
| `--lc-bottom-sheet-z-index` | `999` |

### lc-breadcrumbs

Class: `lc-breadcrumbs`

Parts:

| Part | Description |
|---|---|
| `lc-breadcrumbs-container` | — |
| `lc-breadcrumbs-list` | — |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-breadcrumbs-current-color` | `var(--text-color)` |
| `--lc-breadcrumbs-current-font-weight` | `var(--font-bold, 700)` |
| `--lc-breadcrumbs-font-size` | `var(--text-sm, 0.875rem)` |
| `--lc-breadcrumbs-font-weight` | `var(--control-weight, var(--font-medium, 500))` |
| `--lc-breadcrumbs-gap` | `0.5rem` |
| `--lc-breadcrumbs-letter-spacing` | `var(--control-tracking, normal)` |
| `--lc-breadcrumbs-link-color` | `var(--text-muted, #6b7280)` |
| `--lc-breadcrumbs-link-hover-color` | `var(--color-primary)` |
| `--lc-breadcrumbs-separator-color` | `var(--text-muted, #9ca3af)` |
| `--lc-breadcrumbs-text-transform` | `var(--control-transform, none)` |

### lc-button

Class: `lc-button`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-button-active-background` | `var(--color-primary-darker)` |
| `--lc-button-active-shadow` | `var(--lc-button-shadow, var(--shadow-field, none))` |
| `--lc-button-active-translate` | `var(--motion-press, 0 0)` |
| `--lc-button-backdrop` | `none` |
| `--lc-button-background` | `var(--color-surface-lighter, #e9e6dd)` |
| `--lc-button-border-color` | `transparent` |
| `--lc-button-border-radius` | `var(--radius-field, var(--radius-md, 0.375rem))` |
| `--lc-button-border-width` | `var(--border-width, 0)` |
| `--lc-button-color` | `var(--lc-button-text-color, var(--text-color, #131711))` |
| `--lc-button-danger-active-background` | `var(--color-danger-darker)` |
| `--lc-button-danger-background` | `var(--color-danger)` |
| `--lc-button-danger-border-color` | `var(--color-danger)` |
| `--lc-button-danger-color` | `var(--lc-button-text-color, #fff)` |
| `--lc-button-danger-hover-background` | `var(--color-danger-dark)` |
| `--lc-button-danger-hover-border-color` | `var(--color-danger-dark)` |
| `--lc-button-default-hover-background` | `var(--color-surface-light, #f2f0ea)` |
| `--lc-button-disabled-opacity` | `var(--lc-link-disabled-opacity, 0.5)` |
| `--lc-button-font-size` | `var(--text-sm, 0.875rem)` |
| `--lc-button-font-weight` | `var(--control-weight, var(--font-bold, 700))` |
| `--lc-button-gap` | `0.5rem` |
| `--lc-button-ghost-color` | `var(--text-color)` |
| `--lc-button-ghost-hover-background` | `var(--color-surface-dark)` |
| `--lc-button-ghost-hover-color` | `var(--lc-button-ghost-color, var(--text-color))` |
| `--lc-button-glass-backdrop` | `blur(8px)` |
| `--lc-button-glass-background` | `rgba(255, 255, 255, 0.85)` |
| `--lc-button-glass-border-color` | `rgba(0, 0, 0, 0.1)` |
| `--lc-button-glass-border-radius` | `9999px` |
| `--lc-button-glass-border-width` | `1px` |
| `--lc-button-glass-color` | `var(--text-color)` |
| `--lc-button-glass-hover-background` | `rgba(255, 255, 255, 0.95)` |
| `--lc-button-glass-shadow` | `0 2px 8px rgba(0, 0, 0, 0.15)` |
| `--lc-button-height` | `2.5rem` |
| `--lc-button-hover-background` | `var(--color-primary-dark)` |
| `--lc-button-hover-border-color` | `var(--lc-button-border-color, transparent)` |
| `--lc-button-hover-color` | `var(--lc-button-color)` |
| `--lc-button-hover-shadow` | `var(--lc-button-shadow, var(--shadow-field, none))` |
| `--lc-button-hover-translate` | `var(--motion-lift, 0 0)` |
| `--lc-button-letter-spacing` | `var(--control-tracking, normal)` |
| `--lc-button-lg-font-size` | `1.1rem` |
| `--lc-button-lg-gap` | `0.625rem` |
| `--lc-button-lg-height` | `3rem` |
| `--lc-button-lg-padding-x` | `1.5rem` |
| `--lc-button-line-height` | `1.5` |
| `--lc-button-md-font-size` | `0.9rem` |
| `--lc-button-md-gap` | `0.5rem` |
| `--lc-button-md-height` | `2.5rem` |
| `--lc-button-md-padding-x` | `1.25rem` |
| `--lc-button-outline-border-color` | `var(--border-color, #d5d0c4)` |
| `--lc-button-outline-border-width` | `2px` |
| `--lc-button-outline-color` | `var(--text-color)` |
| `--lc-button-padding-x` | `1rem` |
| `--lc-button-primary-active-background` | `var(--color-primary-darker)` |
| `--lc-button-primary-background` | `var(--color-primary)` |
| `--lc-button-primary-border-color` | `var(--color-primary)` |
| `--lc-button-primary-color` | `var(--lc-button-text-color, #fff)` |
| `--lc-button-primary-font-weight` | `var(--lc-button-font-weight, var(--control-weight, var(--font-bold, 700)))` |
| `--lc-button-primary-hover-background` | `var(--color-primary-dark)` |
| `--lc-button-primary-hover-border-color` | `var(--color-primary-dark)` |
| `--lc-button-secondary-active-background` | `var(--color-secondary-darker)` |
| `--lc-button-secondary-background` | `var(--color-secondary)` |
| `--lc-button-secondary-border-color` | `var(--color-secondary)` |
| `--lc-button-secondary-color` | `var(--lc-button-text-color, #fff)` |
| `--lc-button-secondary-hover-background` | `var(--color-secondary-dark)` |
| `--lc-button-secondary-hover-border-color` | `var(--color-secondary-dark)` |
| `--lc-button-selected-background` | `var(--color-primary)` |
| `--lc-button-selected-border-color` | `var(--color-primary)` |
| `--lc-button-selected-color` | `var(--lc-button-primary-color, #fff)` |
| `--lc-button-selected-hover-background` | `var(--color-primary-dark)` |
| `--lc-button-shadow` | `var(--shadow-field, none)` |
| `--lc-button-sm-font-size` | `0.8rem` |
| `--lc-button-sm-gap` | `0.375rem` |
| `--lc-button-sm-height` | `2rem` |
| `--lc-button-sm-padding-x` | `0.8rem` |
| `--lc-button-success-active-background` | `var(--color-success-darker)` |
| `--lc-button-success-background` | `var(--color-success)` |
| `--lc-button-success-border-color` | `var(--color-success)` |
| `--lc-button-success-color` | `var(--lc-button-text-color, #fff)` |
| `--lc-button-success-hover-background` | `var(--color-success-dark)` |
| `--lc-button-success-hover-border-color` | `var(--color-success-dark)` |
| `--lc-button-text-color` | `var(--text-color, #131711)` |
| `--lc-button-text-transform` | `var(--control-transform, none)` |
| `--lc-button-transition` | `translate 0.1s ease-in-out, scale 0.1s ease-in-out, background-color 0.2s ease-in-out, border-color 0.2s ease-in-out, box-shadow 0.15s ease-in-out, color 0.2s ease-in-out` |
| `--lc-button-warning-active-background` | `var(--color-warning-darker)` |
| `--lc-button-warning-background` | `var(--color-warning)` |
| `--lc-button-warning-border-color` | `var(--color-warning)` |
| `--lc-button-warning-color` | `var(--lc-button-text-color, #fff)` |
| `--lc-button-warning-hover-background` | `var(--color-warning-dark)` |
| `--lc-button-warning-hover-border-color` | `var(--color-warning-dark)` |
| `--lc-button-width` | `fit-content` |
| `--lc-button-xl-font-size` | `1.25rem` |
| `--lc-button-xl-gap` | `0.75rem` |
| `--lc-button-xl-height` | `3.5rem` |
| `--lc-button-xl-padding-x` | `2rem` |
| `--lc-button-xs-font-size` | `0.6rem` |
| `--lc-button-xs-gap` | `0.25rem` |
| `--lc-button-xs-height` | `1.5rem` |
| `--lc-button-xs-padding-x` | `0.5rem` |
| `--lc-link-disabled-opacity` | `0.5` |

### lc-calendar

Class: `lc-calendar`

Parts:

| Part | Description |
|---|---|
| `lc-calendar-container` | Main calendar container |
| `lc-calendar-view-toggle` | View mode toggle container |
| `lc-calendar-toggle-btn` | Toggle button |
| `toggle-btn-active` | Active toggle button |
| `lc-calendar-header` | Grid view header with navigation |
| `lc-calendar-nav-btn` | Navigation buttons |
| `lc-calendar-month-label` | Current month/year label |
| `lc-calendar-today-btn` | Jump to today button |
| `lc-calendar-grid` | Calendar grid container |
| `lc-calendar-weekday-header` | Weekday names row |
| `lc-calendar-weekday` | Individual weekday name |
| `lc-calendar-days-grid` | Grid of day cells |
| `lc-calendar-day` | Individual day cell |
| `day-today` | Today's day cell |
| `day-selected` | Selected day cell |
| `day-other-month` | Day cell from adjacent month |
| `lc-calendar-day-number` | Day number text |
| `lc-calendar-day-events` | Container for event indicators |
| `lc-calendar-event` | Event indicator in grid |
| `lc-calendar-more-events` | "+N more" indicator |
| `lc-calendar-list` | List view container |
| `lc-calendar-list-section` | Date section in list view |
| `lc-calendar-list-section-title` | Section title (TODAY, TOMORROW, etc.) |
| `lc-calendar-list-item` | Event item in list view |
| `lc-calendar-list-item-image` | Event image in list |
| `lc-calendar-list-item-content` | Event content container |
| `lc-calendar-list-item-title` | Event title |
| `lc-calendar-list-item-meta` | Event time/venue info |
| `lc-calendar-recurring-badge` | Recurring event indicator |
| `lc-calendar-panel` | Day detail panel |
| `lc-calendar-panel-overlay` | Panel backdrop overlay |
| `lc-calendar-panel-header` | Panel header |
| `lc-calendar-panel-title` | Panel date title |
| `lc-calendar-panel-close` | Panel close button |
| `lc-calendar-panel-content` | Panel event list |
| `lc-calendar-panel-item` | Event item in panel |
| `lc-calendar-panel-empty` | Empty panel message |
| `lc-calendar-empty` | Empty state container |
| `lc-calendar-week-view` | Week view container |
| `lc-calendar-week-label` | The week's date range in the week header (also part `month-label`) |
| `lc-calendar-week-day` | One day row of the week view; also `week-day-today`, `week-day-selected` |
| `lc-calendar-week-day-label` | The left column of a week row |
| `lc-calendar-week-day-number` | The large day numeral (also part `day-number`); also `week-day-number-today` |
| `lc-calendar-weekday-name` | The weekday under the numeral |
| `lc-calendar-week-events` | The right column of a week row |
| `lc-calendar-week-event` | The wrapper around one event in a week row |
| `lc-calendar-week-event-card` | The default event card (time and title) |
| `lc-calendar-week-event-time` | The default card's time |
| `lc-calendar-week-event-title` | The default card's title |
| `lc-calendar-nav-btn-prev` | — |
| `lc-calendar-nav-btn-next` | — |
| `lc-calendar-grid-view` | — |
| `lc-calendar-panel-item-image` | — |
| `lc-calendar-panel-item-content` | — |
| `lc-calendar-panel-item-title` | — |
| `lc-calendar-panel-item-meta` | — |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-calendar-week-border-color` | `var(--border-color, #d2d5d0)` |
| `--lc-calendar-week-day-padding` | `1rem 0` |
| `--lc-calendar-week-gap` | `1.5rem` |
| `--lc-calendar-week-label-width` | `8rem` |
| `--lc-calendar-week-number-color` | `var(--text-muted, #6b716b)` |
| `--lc-calendar-week-number-font-size` | `72px` |
| `--lc-calendar-week-number-today-color` | `var(--text-color, #101210)` |
| `--lc-calendar-week-selected-background` | `color-mix(in srgb, var(--color-primary, #101210) 5%, transparent)` |

### lc-card

Class: `lc-card`

Parts:

| Part | Description |
|---|---|
| `lc-card-header` | The card header container |
| `lc-card-body` | The card body container |
| `lc-card-footer` | The card footer container |
| `lc-card-header-row` | The header row drawn when `heading` or `icon` is set (also part `header`) |
| `lc-card-icon` | The soft square around the icon |
| `lc-card-heading` | The heading text |
| `lc-card-actions` | The wrapper around the actions slot |
| `lc-card-header-spacer` | — |
| `lc-card-link` | — |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-card-active-shadow` | `none` |
| `--lc-card-active-translate` | `var(--motion-press, 0 0)` |
| `--lc-card-background` | `var(--color-surface)` |
| `--lc-card-border-color` | `var(--border-color)` |
| `--lc-card-border-radius` | `var(--radius-box, var(--radius-md, 0.75rem))` |
| `--lc-card-border-width` | `var(--border-width, 1px)` |
| `--lc-card-color` | `inherit` |
| `--lc-card-footer-background-color` | `transparent` |
| `--lc-card-footer-border-color` | `var(--border-color)` |
| `--lc-card-footer-border-style` | `solid` |
| `--lc-card-footer-border-width` | `0` |
| `--lc-card-footer-justify` | `flex-end` |
| `--lc-card-footer-padding` | `var(--lc-card-sm-padding, 1rem)` |
| `--lc-card-gradient-from` | — |
| `--lc-card-header-background-color` | `transparent` |
| `--lc-card-header-border-color` | `var(--border-color)` |
| `--lc-card-header-border-width` | `0` |
| `--lc-card-header-gap` | `0.5rem` |
| `--lc-card-header-padding` | `var(--lc-card-sm-padding, 1rem)` |
| `--lc-card-heading-color` | `var(--text-color, #101210)` |
| `--lc-card-heading-font-size` | `14px` |
| `--lc-card-heading-font-weight` | `600` |
| `--lc-card-hover-border-color` | `var(--color-primary)` |
| `--lc-card-hover-shadow` | `var(--lc-card-shadow, var(--shadow-box, none))` |
| `--lc-card-hover-translate` | `var(--motion-lift, 0 0)` |
| `--lc-card-icon-background` | `var(--color-surface-light, #f8f9f7)` |
| `--lc-card-icon-border-radius` | `6px` |
| `--lc-card-icon-color` | `var(--text-secondary, #3f443f)` |
| `--lc-card-lg-padding` | `1.8rem` |
| `--lc-card-linear-to` | `var(--lc-card-gradient-from)` |
| `--lc-card-md-padding` | `1.3rem` |
| `--lc-card-shadow` | `var(--shadow-box, none)` |
| `--lc-card-sm-padding` | `1rem` |
| `--lc-card-xs-padding` | `0.6rem` |

### lc-checkbox

Class: `lc-checkbox`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-checkbox-background-color` | `var(--color-surface)` |
| `--lc-checkbox-border-color` | `var(--color-primary)` |
| `--lc-checkbox-border-radius` | `var(--radius-selector, var(--radius-md, 0.375rem))` |
| `--lc-checkbox-border-width` | `2px` |
| `--lc-checkbox-checked-background-color` | `var(--color-primary)` |
| `--lc-checkbox-checked-border-color` | `var(--color-primary)` |
| `--lc-checkbox-checked-color` | `white` |
| `--lc-checkbox-disabled-background-color` | `var(--color-surface-dark)` |
| `--lc-checkbox-focus-outline-color` | `var(--color-focus, var(--color-primary))` |
| `--lc-checkbox-gap` | `0.5rem` |
| `--lc-checkbox-hover-border-color` | `var(--color-primary)` |
| `--lc-checkbox-label-color` | `var(--text-color)` |
| `--lc-checkbox-label-font-size` | `var(--text-base, 1rem)` |
| `--lc-checkbox-label-font-weight` | `var(--font-medium, 500)` |
| `--lc-checkbox-label-letter-spacing` | `var(--control-tracking, normal)` |
| `--lc-checkbox-label-text-transform` | `var(--control-transform, none)` |
| `--lc-checkbox-round-border-color` | `rgba(0, 0, 0, 0.18)` |
| `--lc-checkbox-round-border-width` | `1.5px` |
| `--lc-checkbox-shadow` | `var(--shadow-field, none)` |
| `--lc-checkbox-size` | `1.5rem` |

### lc-circle

Class: `lc-circle`

### lc-clipboard

Class: `lc-clipboard`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-clipboard-color` | `inherit` |
| `--lc-clipboard-copied-color` | `var(--color-success)` |
| `--lc-clipboard-failed-color` | `var(--color-danger)` |

### lc-code-block

Class: `lc-code-block`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-code-block-background` | `var(--color-surface-light)` |
| `--lc-code-block-border-color` | `var(--border-color)` |
| `--lc-code-block-border-radius` | `var(--radius-box, var(--radius-md, 0.375rem))` |
| `--lc-code-block-border-width` | `var(--border-width, 1px)` |
| `--lc-code-block-color` | `var(--text-color)` |
| `--lc-code-block-font-family` | `var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace)` |
| `--lc-code-block-font-size` | `var(--text-caption, 0.8125rem)` |
| `--lc-code-block-gutter-color` | `var(--text-disabled)` |
| `--lc-code-block-header-background` | `transparent` |
| `--lc-code-block-header-color` | `var(--text-muted)` |
| `--lc-code-block-highlight-background` | `color-mix(in srgb, var(--color-primary) 10%, transparent)` |
| `--lc-code-block-line-height` | `1.6` |

### lc-color-picker

Class: `lc-color-picker`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-color-picker-accent` | `var(--color-primary)` |
| `--lc-color-picker-checker-a` | `#d9d9d9` |
| `--lc-color-picker-checker-b` | `#8a8a8a` |
| `--lc-color-picker-chip-gap` | `0.375rem` |
| `--lc-color-picker-chip-size` | `1.5rem` |
| `--lc-color-picker-gap` | `0.5rem` |
| `--lc-color-picker-hex-font` | `ui-monospace, SFMono-Regular, Menlo, monospace` |
| `--lc-color-picker-opacity` | `1` |
| `--lc-color-picker-swatch-size` | `2rem` |
| `--lc-color-picker-value` | `transparent` |
| `--lc-input-background-color` | `var(--color-surface)` |
| `--lc-input-border-color` | `var(--border-color)` |
| `--lc-input-border-radius` | `var(--radius-md, 0.375rem)` |
| `--lc-input-color` | `var(--text-color)` |
| `--lc-input-focus-border-color` | `var(--color-primary)` |
| `--lc-input-focus-shadow` | `0 0 0 3px var(--lc-input-focus-shadow-color, rgba(124, 111, 100, 0.1))` |
| `--lc-input-focus-shadow-color` | `rgba(124, 111, 100, 0.1)` |
| `--lc-input-font-size` | `var(--text-sm, 0.875rem)` |
| `--lc-input-line-height` | `var(--leading-normal, 1.5)` |
| `--lc-input-padding-x` | `0.75rem` |
| `--lc-input-padding-y` | `0.5rem` |

### lc-command-palette

Class: `lc-command-palette`

Parts:

| Part | Description |
|---|---|
| `lc-command-palette-panel` | — |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-command-palette-panel-background` | `var(--color-surface)` |
| `--lc-command-palette-panel-border-color` | `var(--border-color)` |
| `--lc-command-palette-panel-border-radius` | `var(--radius-box, var(--radius-md, 0.375rem))` |
| `--lc-command-palette-panel-shadow` | `var(--shadow-box, 0 8px 24px rgba(0, 0, 0, 0.18))` |
| `--lc-command-palette-panel-z-index` | `1100` |
| `--lc-command-palette-trigger-background` | `var(--color-surface)` |
| `--lc-command-palette-trigger-border-color` | `var(--border-color)` |
| `--lc-command-palette-trigger-border-radius` | `var(--radius-field, var(--radius-md, 0.375rem))` |
| `--lc-command-palette-trigger-color` | `var(--text-muted)` |
| `--lc-command-palette-trigger-hover-border-color` | `var(--text-muted)` |
| `--lc-command-palette-trigger-width` | `16rem` |

### lc-comment

Class: `lc-comment`

Parts:

| Part | Description |
|---|---|
| `lc-comment-avatar` | — |
| `lc-comment-main` | — |
| `lc-comment-header` | — |
| `lc-comment-author` | — |
| `lc-comment-time` | — |
| `lc-comment-hidden` | — |
| `lc-comment-body` | — |
| `lc-comment-actions` | — |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-comment-actions-gap` | `0.25rem` |
| `--lc-comment-author-color` | `var(--text-color, inherit)` |
| `--lc-comment-author-font-size` | `var(--text-sm, 0.875rem)` |
| `--lc-comment-author-font-weight` | `var(--font-semibold, 600)` |
| `--lc-comment-body-color` | `var(--text-color, inherit)` |
| `--lc-comment-body-font-size` | `var(--text-sm, 0.875rem)` |
| `--lc-comment-color` | `var(--text-color, inherit)` |
| `--lc-comment-gap` | `0.75rem` |
| `--lc-comment-hidden-opacity` | `0.55` |
| `--lc-comment-main-gap` | `0.25rem` |
| `--lc-comment-time-color` | `var(--text-muted, #6b7280)` |
| `--lc-comment-time-font-size` | `var(--text-xs, 0.75rem)` |

### lc-composer

Class: `lc-composer`

Parts:

| Part | Description |
|---|---|
| `lc-composer-shell` | The composer surface |
| `lc-composer-above` | The slot wrapper above the row |
| `lc-composer-row` | The row holding start, textarea, send and end |
| `lc-composer-start` | The start slot wrapper |
| `lc-composer-input` | The textarea |
| `lc-composer-send` | The Send button |
| `lc-composer-end` | The end slot wrapper |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-composer-above-color` | `var(--text-muted, #6b7280)` |
| `--lc-composer-above-font-size` | `var(--text-xs, 0.75rem)` |
| `--lc-composer-background` | `var(--color-surface, #ffffff)` |
| `--lc-composer-border-color` | `var(--border-color, #d2d5d0)` |
| `--lc-composer-border-radius` | `var(--radius-field, var(--radius-md, 0.5rem))` |
| `--lc-composer-border-width` | `var(--border-width, 1px)` |
| `--lc-composer-color` | `var(--text-color, #101210)` |
| `--lc-composer-disabled-opacity` | `0.6` |
| `--lc-composer-focus-color` | `var(--color-primary, #101210)` |
| `--lc-composer-font-size` | `max(16px, var(--text-base, 1rem))` |
| `--lc-composer-font-weight` | `var(--font-normal, 400)` |
| `--lc-composer-gap` | `0.25rem` |
| `--lc-composer-input-background` | `var(--color-surface-light, transparent)` |
| `--lc-composer-input-border-color` | `var(--border-color, #d2d5d0)` |
| `--lc-composer-input-border-radius` | `var(--radius-field, var(--radius-md, 0.5rem))` |
| `--lc-composer-input-border-width` | `1px` |
| `--lc-composer-input-color` | `var(--text-color, #101210)` |
| `--lc-composer-input-padding-block` | `0.5rem` |
| `--lc-composer-input-padding-inline` | `0.75rem` |
| `--lc-composer-input-shadow` | `none` |
| `--lc-composer-line-height` | `1.5` |
| `--lc-composer-padding` | `0.5rem` |
| `--lc-composer-placeholder-color` | `var(--text-muted, #6b7280)` |
| `--lc-composer-row-gap` | `0.375rem` |
| `--lc-composer-send-background` | `var(--color-primary, #101210)` |
| `--lc-composer-send-border-color` | `transparent` |
| `--lc-composer-send-border-radius` | `var(--radius-selector, 999px)` |
| `--lc-composer-send-border-width` | `0` |
| `--lc-composer-send-color` | `var(--color-on-primary, #ffffff)` |
| `--lc-composer-send-size` | `var(--lc-composer-target, 44px)` |
| `--lc-composer-shadow` | `var(--shadow-field, none)` |
| `--lc-composer-target` | `44px` |

### lc-container

Class: `lc-container`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-container-background` | `var(--color-surface-lighter)` |
| `--lc-container-border-color` | `var(--color-surface-dark)` |
| `--lc-container-border-radius` | `var(--radius-box, var(--radius-md, 0.375rem))` |
| `--lc-container-border-width` | `var(--border-width, 1px)` |
| `--lc-container-lg-padding` | — |
| `--lc-container-md-padding` | — |
| `--lc-container-none-padding` | — |
| `--lc-container-overflow` | `visible` |
| `--lc-container-sm-padding` | — |

### lc-context-menu

Class: `lc-context-menu`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-context-menu-background` | `var(--color-surface-dark)` |
| `--lc-context-menu-border-color` | `var(--color-surface)` |
| `--lc-context-menu-border-radius` | `var(--radius-md, 0.375rem)` |
| `--lc-context-menu-color` | `var(--text-color, inherit)` |
| `--lc-context-menu-danger-color` | `var(--color-danger)` |
| `--lc-context-menu-font-size` | `var(--text-sm, 0.875rem)` |
| `--lc-context-menu-gap` | `0.5rem` |
| `--lc-context-menu-hover-background` | `var(--color-surface-light)` |
| `--lc-context-menu-item-padding` | `0.3rem 0.75rem` |
| `--lc-context-menu-max-width` | `360px` |
| `--lc-context-menu-min-width` | `200px` |
| `--lc-context-menu-separator` | `var(--color-surface)` |
| `--lc-context-menu-shadow` | `var(--shadow-lg, 0 8px 24px rgba(0, 0, 0, 0.35))` |

### lc-conversation-row

Class: `lc-conversation-row`

Parts:

| Part | Description |
|---|---|
| `lc-conversation-row-button` | The button wrapping the row |
| `lc-conversation-row-avatar` | The avatar |
| `lc-conversation-row-text` | The name and last-line column |
| `lc-conversation-row-top` | The name line |
| `lc-conversation-row-name` | The conversation name |
| `lc-conversation-row-bottom` | The last-line row |
| `lc-conversation-row-last` | The last message preview (or typing text) |
| `lc-conversation-row-trailing` | The time and state column |
| `lc-conversation-row-time` | The formatted time |
| `lc-conversation-row-meta` | The pinned, muted and unread marks |
| `lc-conversation-row-pinned` | The pin icon when `pinned` |
| `lc-conversation-row-muted` | The muted icon when `muted` |
| `lc-conversation-row-unread` | The unread count badge |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-conversation-row-active-background` | `color-mix(in srgb, var(--color-primary, #101210) 10%, var(--color-surface, #ffffff))` |
| `--lc-conversation-row-active-border-color` | `var(--lc-conversation-row-border-color, transparent)` |
| `--lc-conversation-row-background` | `var(--color-surface, #ffffff)` |
| `--lc-conversation-row-border-color` | `transparent` |
| `--lc-conversation-row-border-radius` | `var(--radius-box, 0.75rem)` |
| `--lc-conversation-row-border-width` | `0` |
| `--lc-conversation-row-color` | `var(--text-color, #101210)` |
| `--lc-conversation-row-focus-color` | `var(--color-focus, var(--color-primary, #101210))` |
| `--lc-conversation-row-gap` | `0.75rem` |
| `--lc-conversation-row-hover-background` | `var(--color-hover, var(--color-surface-light, #f8f9f7))` |
| `--lc-conversation-row-last-color` | `var(--text-muted, #6b7280)` |
| `--lc-conversation-row-last-font-size` | `var(--text-xs, 0.8125rem)` |
| `--lc-conversation-row-line-gap` | `0.375rem` |
| `--lc-conversation-row-meta-gap` | `0.25rem` |
| `--lc-conversation-row-min-height` | `64px` |
| `--lc-conversation-row-muted-color` | `var(--text-muted, #6b7280)` |
| `--lc-conversation-row-name-color` | `var(--text-color, #101210)` |
| `--lc-conversation-row-name-font-size` | `var(--text-sm, 0.9375rem)` |
| `--lc-conversation-row-name-font-weight` | `var(--font-semibold, 600)` |
| `--lc-conversation-row-padding-block` | `0.5rem` |
| `--lc-conversation-row-padding-inline` | `0.75rem` |
| `--lc-conversation-row-pinned-color` | `var(--text-muted, #6b7280)` |
| `--lc-conversation-row-text-gap` | `0.125rem` |
| `--lc-conversation-row-time-color` | `var(--text-muted, #6b7280)` |
| `--lc-conversation-row-time-font-size` | `var(--text-xs, 0.6875rem)` |
| `--lc-conversation-row-trailing-gap` | `0.25rem` |
| `--lc-conversation-row-transition` | `120ms ease` |
| `--lc-conversation-row-typing-color` | `var(--color-primary, #101210)` |
| `--lc-conversation-row-unread-background` | `var(--color-primary, #101210)` |
| `--lc-conversation-row-unread-color` | `var(--color-on-primary, #ffffff)` |

### lc-cta-section

Class: `lc-cta-section`

### lc-darkmode

Class: `lc-darkmode`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-darkmode-gap` | `0.75rem` |
| `--lc-darkmode-label-color` | `var(--lc-label-color, var(--text-color))` |
| `--lc-darkmode-label-font-weight` | `var(--lc-label-font-weight, 600)` |
| `--lc-darkmode-label-size` | `var(--lc-label-font-size, 0.75rem)` |
| `--lc-darkmode-label-tracking` | `var(--lc-label-letter-spacing, normal)` |
| `--lc-darkmode-label-transform` | `var(--lc-label-text-transform, none)` |
| `--lc-label-color` | `var(--text-color)` |
| `--lc-label-font-size` | `0.75rem` |
| `--lc-label-font-weight` | `600` |
| `--lc-label-letter-spacing` | `normal` |
| `--lc-label-text-transform` | `none` |

### lc-data-table

Class: `lc-data-table`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-data-table-footer-border-color` | `var(--border-color, rgba(0, 0, 0, 0.08))` |
| `--lc-data-table-footer-gap` | `1rem` |
| `--lc-data-table-footer-justify` | `flex-end` |
| `--lc-data-table-footer-padding` | `0.5rem 0.75rem` |
| `--lc-data-table-height` | `100%` |
| `--lc-data-table-width` | `100%` |

### lc-day-strip

Class: `lc-day-strip`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-day-strip-background` | `transparent` |
| `--lc-day-strip-border-radius` | `9999px` |
| `--lc-day-strip-color` | `var(--text-muted, inherit)` |
| `--lc-day-strip-day-gap` | `0.125rem` |
| `--lc-day-strip-dot-color` | `var(--color-primary, currentColor)` |
| `--lc-day-strip-dot-size` | `4px` |
| `--lc-day-strip-gap` | `0.375rem` |
| `--lc-day-strip-hover-color` | `var(--text-color, inherit)` |
| `--lc-day-strip-number-color` | `var(--text-color, inherit)` |
| `--lc-day-strip-number-font-size` | `0.9375rem` |
| `--lc-day-strip-number-font-weight` | `800` |
| `--lc-day-strip-padding-bottom` | `0.375rem` |
| `--lc-day-strip-padding-y` | `0.4375rem` |
| `--lc-day-strip-selected-background` | `var(--color-primary)` |
| `--lc-day-strip-selected-color` | `var(--color-on-primary, #ffffff)` |
| `--lc-day-strip-today-color` | `var(--color-primary, currentColor)` |
| `--lc-day-strip-weekday-font-size` | `0.625rem` |
| `--lc-day-strip-weekday-font-weight` | `700` |

### lc-device

Class: `lc-device`

Parts:

| Part | Description |
|---|---|
| `lc-device-container` | The device outer frame |
| `lc-device-screen` | The device screen area |
| `lc-device-notch` | The iPhone notch element |
| `lc-device-home-indicator` | The iPhone home indicator |

### lc-divider

Class: `lc-divider`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-divider-color` | `rgba(0, 0, 0, 0.05)` |
| `--lc-divider-font-size` | `1.5rem` |
| `--lc-divider-padding` | `1rem` |
| `--lc-divider-resize-handle` | `6px` |
| `--lc-divider-size` | `2px` |

### lc-draggable

Class: `lc-draggable`

### lc-drawer

Class: `lc-drawer`

Parts:

| Part | Description |
|---|---|
| `lc-drawer-backdrop` | The backdrop overlay |
| `lc-drawer-panel` | The drawer panel container |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-drawer-animation-duration` | `0.25s` |
| `--lc-drawer-background` | `var(--color-surface-light, #ffffff)` |
| `--lc-drawer-border-color` | `var(--color-surface)` |
| `--lc-drawer-border-radius` | `0` |
| `--lc-drawer-border-width` | `0` |
| `--lc-drawer-height` | `50vh` |
| `--lc-drawer-max-height` | `80vh` |
| `--lc-drawer-max-width` | `400px` |
| `--lc-drawer-min-height` | `200px` |
| `--lc-drawer-min-width` | `min(70%, 280px)` |
| `--lc-drawer-overlay-background` | `rgba(0, 0, 0, 0.6)` |
| `--lc-drawer-overlay-blur` | `blur(2px)` |
| `--lc-drawer-overlay-z-index` | `100` |
| `--lc-drawer-panel-z-index` | `1001` |
| `--lc-drawer-shadow` | `var(--shadow-box, var(--shadow-xl, 0 0 30px rgba(0, 0, 0, 0.4)))` |
| `--lc-drawer-transition` | `transform var(--lc-drawer-animation-duration, 0.3s) ease-in-out, opacity var(--lc-drawer-animation-duration, 0.3s) ease-in-out` |
| `--lc-drawer-width` | `280px` |
| `--lc-drawer-z-index` | `1000` |

### lc-droparea

Class: `lc-droparea`

### lc-dropdown

Class: `lc-dropdown`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-dropdown-active-background` | `var(--color-primary, #fabd2f)` |
| `--lc-dropdown-background` | `var(--color-surface-light, #282828)` |
| `--lc-dropdown-border-color` | `var(--border-color, #504945)` |
| `--lc-dropdown-border-width` | `var(--border-width, 1px)` |
| `--lc-dropdown-color` | `var(--text-color, default)` |
| `--lc-dropdown-gap` | `1px` |
| `--lc-dropdown-hover-background` | `rgba(255, 255, 255, 0.1)` |
| `--lc-dropdown-max-width` | `400px` |
| `--lc-dropdown-min-width` | `200px` |
| `--lc-dropdown-padding` | — |
| `--lc-dropdown-radius` | `var(--radius-box, var(--radius-md, 0.375rem))` |
| `--lc-dropdown-separator` | `var(--color-surface-dark, rgba(80, 73, 69, 0.5))` |
| `--lc-dropdown-shadow` | `var(--shadow-box, 0 8px 24px rgba(0, 0, 0, 0.5))` |
| `--lc-dropdown-text-muted` | `var(--text-muted, #a89984)` |

### lc-editable

Class: none

### lc-empty-state

Class: `lc-empty-state`

Parts:

| Part | Description |
|---|---|
| `lc-empty-state-root` | — |
| `lc-empty-state-icon` | — |
| `lc-empty-state-title` | — |
| `lc-empty-state-description` | — |
| `lc-empty-state-actions` | — |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-empty-state-align` | `center` |
| `--lc-empty-state-background` | `transparent` |
| `--lc-empty-state-border` | `none` |
| `--lc-empty-state-border-radius` | `0` |
| `--lc-empty-state-color` | `var(--text-color)` |
| `--lc-empty-state-desc-line-height` | `1.5` |
| `--lc-empty-state-desc-max-width` | `32ch` |
| `--lc-empty-state-desc-opacity` | `0.65` |
| `--lc-empty-state-desc-size` | `var(--text-sm, 0.85rem)` |
| `--lc-empty-state-gap` | `0.5rem` |
| `--lc-empty-state-icon-color` | `var(--color-surface-dark, currentColor)` |
| `--lc-empty-state-padding` | `2rem 1rem` |
| `--lc-empty-state-shadow` | `none` |
| `--lc-empty-state-text-align` | `center` |
| `--lc-empty-state-title-font-weight` | `var(--font-semibold, 600)` |
| `--lc-empty-state-title-size` | `var(--text-base, 0.95rem)` |

### lc-example

Class: `lc-example`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-example-background` | `var(--color-surface)` |
| `--lc-example-border-color` | `var(--border-color)` |
| `--lc-example-border-radius` | `var(--radius-box, var(--radius-md, 0.375rem))` |
| `--lc-example-header-background` | `transparent` |
| `--lc-example-pattern-color` | `var(--border-color)` |
| `--lc-example-stage-background` | `var(--canvas-background)` |
| `--lc-example-strip-background` | `var(--color-surface-light)` |

### lc-faq-section

Class: `lc-faq-section`

### lc-feature-grid

Class: `lc-feature-grid`

### lc-file-upload

Class: `lc-file-upload`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-file-upload-background` | `var(--color-surface)` |
| `--lc-file-upload-border-color` | `var(--color-primary)` |
| `--lc-file-upload-border-radius` | `var(--radius-lg, 0.5rem)` |
| `--lc-file-upload-hover-background` | `var(--color-hover)` |
| `--lc-file-upload-hover-border-color` | `var(--color-primary)` |

### lc-flex

Class: `lc-flex`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-flex-align` | `stretch` |
| `--lc-flex-direction` | `row` |
| `--lc-flex-gap` | — |
| `--lc-flex-justify` | `flex-start` |
| `--lc-flex-wrap` | `nowrap` |

### lc-float-card

Class: `lc-float-card`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-float-card-delayed-lift` | `-10px` |
| `--lc-float-card-fast-lift` | `-8px` |
| `--lc-float-card-slow-lift` | `-14px` |

### lc-float-panel

Class: none

### lc-flow

Class: `lc-flow`

Parts:

| Part | Description |
|---|---|
| `lc-flow-step` | — |
| `lc-flow-lane` | — |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-flow-accent-color` | `var(--color-primary)` |
| `--lc-flow-arrow-color` | `var(--text-muted)` |
| `--lc-flow-gap` | `var(--spacing-lg, 1rem)` |
| `--lc-flow-gap-size` | — |
| `--lc-flow-lane-width` | `7.5rem` |
| `--lc-flow-phases` | — |
| `--lc-flow-selected-background` | `var(--color-surface-light)` |
| `--lc-flow-selected-border-color` | `var(--color-primary)` |
| `--lc-flow-step-background` | `var(--color-surface)` |
| `--lc-flow-step-border-color` | `var(--border-color)` |
| `--lc-flow-step-border-radius` | `var(--radius-field, var(--radius-md, 0.375rem))` |
| `--lc-flow-step-hover-border-color` | `var(--text-muted)` |

### lc-footer

Class: `lc-footer`

### lc-form

Class: `lc-form`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-form-error-color` | `var(--color-danger, #ef4444)` |
| `--lc-form-field-gap` | `0.5rem` |
| `--lc-form-gap` | `1.25rem` |
| `--lc-form-group-border-color` | `var(--border-color, #d4d4d8)` |
| `--lc-form-group-legend` | `var(--text-muted, #6b7280)` |
| `--lc-form-hint-color` | `var(--text-muted, #6b7280)` |

### lc-grid

Class: `lc-grid`

Parts:

| Part | Description |
|---|---|
| `lc-grid-container` | — |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-grid-align` | `stretch` |
| `--lc-grid-cols` | `var( --lc-grid-columns, repeat(auto-fit, minmax(var(--lc-grid-min-column-width, 250px), 1fr)) )` |
| `--lc-grid-columns` | `repeat(auto-fit, minmax(var(--lc-grid-min-column-width, 250px), 1fr))` |
| `--lc-grid-gap` | `var(--spacing-md, 0.75rem)` |
| `--lc-grid-justify` | `start` |
| `--lc-grid-min-column-width` | `250px` |
| `--lc-grid-rows` | `auto` |

### lc-hero-section

Class: `lc-hero-section`

### lc-icon

Class: `lc-icon`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-icon-mask` | — |
| `--lc-icon-paint` | — |
| `--lc-icon-size` | `calc(var(--spacing, 0.25rem) * 4)` |

### lc-icon-picker

Class: `lc-icon-picker`

### lc-image

Class: none

### lc-image-crop

Class: `lc-image-crop`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-image-crop-background` | `color-mix(in srgb, var(--text-color, #000) 6%, transparent)` |
| `--lc-image-crop-button-background` | `var(--color-primary, currentColor)` |
| `--lc-image-crop-button-color` | `#fff` |
| `--lc-image-crop-color` | `var(--text-color, inherit)` |
| `--lc-image-crop-gap` | `0.875rem` |
| `--lc-image-crop-label-weight` | `700` |
| `--lc-image-crop-muted` | `var(--text-muted, currentColor)` |
| `--lc-image-crop-outline-color` | `var(--color-primary, currentColor)` |
| `--lc-image-crop-outline-width` | `2px` |
| `--lc-image-crop-radius` | `1rem` |
| `--lc-image-crop-ring` | `rgb(255 255 255 / 0.9)` |
| `--lc-image-crop-ring-width` | `2px` |
| `--lc-image-crop-shade` | `rgb(0 0 0 / 0.45)` |
| `--lc-image-crop-small-size` | `0.8125rem` |

### lc-image-viewer

Class: `lc-image-viewer`

Parts:

| Part | Description |
|---|---|
| `lc-image-viewer-dialog` | The screen behind the picture |
| `lc-image-viewer-stage` | Where the picture is moved |
| `lc-image-viewer-image` | The picture; `data-waiting` while it is the small copy |
| `lc-image-viewer-spinner` | What turns while the picture is fetched |
| `lc-image-viewer-retry` | The button when it could not be had |
| `lc-image-viewer-close` | The close button |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-image-viewer-background` | `#000` |
| `--lc-image-viewer-button-background` | `rgb(0 0 0 / 0.55)` |
| `--lc-image-viewer-button-border-radius` | `var(--radius-field, 0.5rem)` |
| `--lc-image-viewer-color` | `#fff` |
| `--lc-image-viewer-pulled` | `0` |

### lc-input

Class: `lc-input`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-input-background` | `var(--color-surface-light, #ffffff)` |
| `--lc-input-border-color` | `var(--border-color, var(--color-surface, #e5e7eb))` |
| `--lc-input-border-radius` | `var(--radius-field, var(--radius-md, 0.375rem))` |
| `--lc-input-border-width` | `var(--border-width, 1px)` |
| `--lc-input-color` | `var(--text-color, inherit)` |
| `--lc-input-disabled-background` | `var(--color-surface-dark)` |
| `--lc-input-disabled-color` | `var(--text-muted)` |
| `--lc-input-disabled-opacity` | `0.6` |
| `--lc-input-focus-background` | `var(--lc-input-background)` |
| `--lc-input-focus-border-color` | `var(--color-primary)` |
| `--lc-input-focus-shadow` | `var(--shadow-focus, 0 0 0 3px color-mix(in srgb, var(--color-focus, var(--color-primary)) 15%, transparent))` |
| `--lc-input-font-size` | `var(--text-sm, 0.9rem)` |
| `--lc-input-font-weight` | `var(--font-normal, 400)` |
| `--lc-input-height` | `2.5rem` |
| `--lc-input-hover-border-color` | `var(--color-primary-light)` |
| `--lc-input-icon-color` | `var(--text-muted)` |
| `--lc-input-icon-offset` | `0.75rem` |
| `--lc-input-icon-size` | `1rem` |
| `--lc-input-label-color` | `var(--text-color, #1a1a1a)` |
| `--lc-input-label-font-size` | `var(--text-sm, 0.875rem)` |
| `--lc-input-label-font-weight` | `var(--font-semibold, 600)` |
| `--lc-input-label-letter-spacing` | `0` |
| `--lc-input-label-margin` | `0.5rem` |
| `--lc-input-label-text-transform` | `none` |
| `--lc-input-line-height` | `1.5rem` |
| `--lc-input-padding-x` | `0.75rem` |
| `--lc-input-padding-y` | `0.5rem` |
| `--lc-input-placeholder-color` | `var(--text-muted, #9ca3af)` |
| `--lc-input-prefix-chars` | `1` |
| `--lc-input-prefix-color` | `var(--text-muted, #9ca3af)` |
| `--lc-input-prefix-font-weight` | `var(--lc-input-font-weight, var(--font-normal, 400))` |
| `--lc-input-prefix-gap` | `0.25rem` |
| `--lc-input-readonly-background` | `var(--color-surface-dark)` |
| `--lc-input-required-color` | `var(--color-warning)` |
| `--lc-input-required-width` | `3px` |
| `--lc-input-shadow` | `var(--shadow-field, var(--shadow-sm, 0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)))` |
| `--lc-input-transition` | `border-color 0.2s ease, background-color 0.2s ease, box-shadow 0.15s ease` |
| `--lc-input-width` | `auto` |

### lc-join

Class: `lc-join`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-input-border-color` | `var(--border-color)` |
| `--lc-input-border-width` | `1px` |
| `--lc-input-focus-border-color` | `var(--color-primary)` |
| `--lc-join-backdrop` | `none` |
| `--lc-join-background` | `transparent` |
| `--lc-join-border-color` | `var(--lc-input-border-color, var(--border-color))` |
| `--lc-join-border-radius` | `var(--radius-md, 0.375rem)` |
| `--lc-join-divider-color` | `var(--lc-input-border-color, var(--border-color))` |
| `--lc-join-overflow` | `hidden` |
| `--lc-join-shadow` | `none` |

### lc-kanban

Class: `lc-kanban`

### lc-kbd

Class: `lc-kbd`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-kbd-background` | `var(--color-surface-light)` |
| `--lc-kbd-border-color` | `var(--border-color)` |
| `--lc-kbd-border-radius` | `var(--radius-selector, var(--radius-sm, 0.25rem))` |
| `--lc-kbd-border-width` | `1px` |
| `--lc-kbd-color` | `var(--text-muted)` |
| `--lc-kbd-font-family` | `var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace)` |
| `--lc-kbd-font-size` | `0.6875rem` |
| `--lc-kbd-font-weight` | `600` |
| `--lc-kbd-padding-x` | `0.375rem` |
| `--lc-kbd-shadow` | `var(--shadow-field, none)` |

### lc-label

Class: `lc-label`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-label-color` | `var(--text-color, #1a1a1a)` |
| `--lc-label-font-size` | `var(--text-sm, 0.875rem)` |
| `--lc-label-font-weight` | `var(--control-weight, var(--font-semibold, 600))` |
| `--lc-label-letter-spacing` | `var(--control-tracking, 0)` |
| `--lc-label-line-height` | `1.4` |
| `--lc-label-margin` | `0.5rem` |
| `--lc-label-text-transform` | `var(--control-transform, none)` |

### lc-language-switcher

Class: `lc-language-switcher`

Parts:

| Part | Description |
|---|---|
| `lc-language-switcher-label` | — |
| `lc-language-switcher-select` | — |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-language-switcher-background` | `var(--canvas-background)` |
| `--lc-language-switcher-border-color` | `var(--border-color)` |
| `--lc-language-switcher-border-radius` | `var(--radius-field, var(--radius-md, 0.375rem))` |
| `--lc-language-switcher-border-width` | `var(--border-width, 1px)` |
| `--lc-language-switcher-color` | `var(--text-color)` |
| `--lc-language-switcher-focus-border-color` | `var(--color-primary)` |
| `--lc-language-switcher-focus-shadow` | `var(--shadow-focus, 0 0 0 3px rgba(250, 189, 47, 0.1))` |
| `--lc-language-switcher-font-size` | `var(--text-sm, 0.875rem)` |
| `--lc-language-switcher-font-weight` | `var(--control-weight, var(--font-medium, 500))` |
| `--lc-language-switcher-gap` | `var(--spacing-sm, 0.5rem)` |
| `--lc-language-switcher-hover-border-color` | `var(--color-primary-light)` |
| `--lc-language-switcher-label-color` | `var(--text-secondary)` |
| `--lc-language-switcher-label-font-size` | `var(--text-sm, 0.875rem)` |
| `--lc-language-switcher-label-font-weight` | `var(--control-weight, var(--font-medium, 500))` |
| `--lc-language-switcher-label-letter-spacing` | `var(--control-tracking, normal)` |
| `--lc-language-switcher-letter-spacing` | `var(--control-tracking, normal)` |
| `--lc-language-switcher-padding` | `var(--spacing-xs, 0.25rem) var(--spacing-sm, 0.5rem)` |
| `--lc-language-switcher-shadow` | `var(--shadow-field, var(--shadow-sm, none))` |

### lc-line-chart

Class: `lc-line-chart`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-line-chart-area-opacity-top` | `0.28` |
| `--lc-line-chart-color` | `var(--color-primary)` |
| `--lc-line-chart-reference-color` | `var(--text-muted)` |

### lc-link

Class: `lc-link`

Parts:

| Part | Description |
|---|---|
| `lc-link-icon` | — |
| `lc-link-anchor` | — |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-link-active-color` | `var(--lc-link-color)` |
| `--lc-link-active-transform` | `scale(0.98)` |
| `--lc-link-color` | `var(--text-color, inherit)` |
| `--lc-link-current-background` | `color-mix(in srgb, var(--color-primary) 10%, transparent)` |
| `--lc-link-current-color` | `var(--color-primary)` |
| `--lc-link-current-font-weight` | `var(--lc-link-font-weight, var(--font-semibold, 600))` |
| `--lc-link-direction` | `row` |
| `--lc-link-disabled-opacity` | `0.5` |
| `--lc-link-font-size` | `var(--text-sm, 0.875rem)` |
| `--lc-link-font-weight` | `var(--font-semibold, 600)` |
| `--lc-link-gap` | `var(--spacing-xs, 0.25rem)` |
| `--lc-link-hover-color` | `var(--lc-link-color)` |
| `--lc-link-hover-opacity` | `0.9` |
| `--lc-link-hover-text-decoration` | `var(--lc-link-text-decoration, none)` |
| `--lc-link-icon-color` | `currentColor` |
| `--lc-link-icon-size` | `1.25rem` |
| `--lc-link-justify-content` | `center` |
| `--lc-link-line-height` | `1.5` |
| `--lc-link-padding-x` | `var(--spacing-md, 0.75rem)` |
| `--lc-link-padding-y` | `var(--spacing-sm, 0.5rem)` |
| `--lc-link-text-decoration` | `none` |
| `--lc-link-transition` | `color 0.2s ease, opacity 0.2s ease, transform 0.1s ease` |
| `--lc-link-visited-color` | `var(--lc-link-color)` |
| `--lc-link-width` | `auto` |

### lc-link-preview

Class: `lc-link-preview`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-link-preview-clamp` | `2` |
| `--lc-link-preview-description-color` | `var(--text-muted)` |
| `--lc-link-preview-description-size` | `var(--text-xs, 0.75rem)` |
| `--lc-link-preview-domain-color` | `var(--text-muted)` |
| `--lc-link-preview-domain-font-weight` | `500` |
| `--lc-link-preview-domain-gap` | `0.375rem` |
| `--lc-link-preview-domain-size` | `var(--text-xs, 0.6875rem)` |
| `--lc-link-preview-favicon-size` | `0.875rem` |
| `--lc-link-preview-gap` | `0.25rem` |
| `--lc-link-preview-padding` | `0.75rem 1rem` |
| `--lc-link-preview-thumb-background` | `var(--color-surface-light)` |
| `--lc-link-preview-thumb-height` | `5.5rem` |
| `--lc-link-preview-thumb-width` | `8rem` |
| `--lc-link-preview-title-color` | `var(--text-color)` |
| `--lc-link-preview-title-font-weight` | `600` |
| `--lc-link-preview-title-size` | `var(--text-sm, 0.875rem)` |

### lc-list

Class: `lc-list`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-list-background` | `transparent` |
| `--lc-list-color` | `inherit` |
| `--lc-list-spacing` | `var(--spacing-sm, 0.5rem)` |

### lc-list-item

Class: none

### lc-list-row

Class: `lc-list-row`

Parts:

| Part | Description |
|---|---|
| `lc-list-row-badge` | — |
| `lc-list-row-text` | — |
| `lc-list-row-label` | — |
| `lc-list-row-hint` | — |
| `lc-list-row-meta` | — |
| `lc-list-row-dot` | — |
| `lc-list-row-chevron` | — |
| `lc-list-row-row` | — |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-list-row-background` | `var(--color-surface)` |
| `--lc-list-row-badge-background` | `var(--color-surface-lighter)` |
| `--lc-list-row-badge-border-radius` | `999px` |
| `--lc-list-row-badge-color` | `inherit` |
| `--lc-list-row-badge-size` | `2.5rem` |
| `--lc-list-row-border-color` | `transparent` |
| `--lc-list-row-border-radius` | `var(--radius-lg, 1rem)` |
| `--lc-list-row-border-width` | `0` |
| `--lc-list-row-chevron-color` | `var(--text-muted)` |
| `--lc-list-row-color` | `var(--text-color)` |
| `--lc-list-row-disabled-opacity` | `0.45` |
| `--lc-list-row-gap` | `0.75rem` |
| `--lc-list-row-hint-color` | `var(--text-muted)` |
| `--lc-list-row-hint-font-weight` | `500` |
| `--lc-list-row-hint-size` | `0.6875rem` |
| `--lc-list-row-hover-background` | `var(--color-hover, var(--color-surface-light))` |
| `--lc-list-row-label-font-weight` | `600` |
| `--lc-list-row-label-size` | `0.875rem` |
| `--lc-list-row-lg-padding` | `1rem 1.125rem` |
| `--lc-list-row-meta-color` | `var(--text-muted)` |
| `--lc-list-row-meta-font-weight` | `600` |
| `--lc-list-row-meta-size` | `0.6875rem` |
| `--lc-list-row-padding` | `0.75rem 0.875rem` |
| `--lc-list-row-selected-background` | `var(--color-primary-surface, color-mix(in srgb, var(--color-primary, #101210) 8%, transparent))` |
| `--lc-list-row-selected-border-color` | `var(--lc-list-row-border-color, transparent)` |
| `--lc-list-row-sm-padding` | `0.5rem 0.75rem` |
| `--lc-list-row-transition` | `120ms ease` |
| `--lc-list-row-unread-color` | `var(--color-primary)` |
| `--lc-list-row-unread-font-weight` | `700` |

### lc-live-tile

Class: `lc-live-tile`

Parts:

| Part | Description |
|---|---|
| `lc-live-tile-front` | The face shown first, holding the children |
| `lc-live-tile-back` | The other side, holding the back slot |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-live-tile-duration` | `600ms` |
| `--lc-live-tile-easing` | `cubic-bezier(0.2, 0.8, 0.2, 1)` |
| `--lc-live-tile-perspective` | `600px` |

### lc-markdown

Class: `lc-markdown`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-markdown-anchor-color` | `var(--text-muted)` |
| `--lc-markdown-block-space` | `1em` |
| `--lc-markdown-blockquote-border-color` | `var(--color-primary)` |
| `--lc-markdown-blockquote-border-width` | `3px` |
| `--lc-markdown-blockquote-color` | `var(--text-muted)` |
| `--lc-markdown-code-background` | `var(--color-surface-light, rgba(255, 255, 255, 0.06))` |
| `--lc-markdown-color` | `var(--text-color)` |
| `--lc-markdown-h1-size` | `1.75em` |
| `--lc-markdown-h2-size` | `1.4em` |
| `--lc-markdown-h3-size` | `1.2em` |
| `--lc-markdown-heading-border` | `1px solid var(--border-color)` |
| `--lc-markdown-heading-font` | `var(--font-heading, inherit)` |
| `--lc-markdown-heading-font-weight` | `var(--font-semibold, 600)` |
| `--lc-markdown-heading-leading` | `1.3` |
| `--lc-markdown-heading-space` | `1.5em` |
| `--lc-markdown-leading` | `var(--leading-relaxed, 1.75)` |
| `--lc-markdown-link-color` | `var(--color-primary)` |
| `--lc-markdown-link-font-weight` | `var(--font-medium, 500)` |
| `--lc-markdown-pre-background` | `var(--color-surface-dark, #1e1e1e)` |
| `--lc-markdown-size` | `var(--text-base, 1rem)` |

### lc-media-card

Class: `lc-media-card`

Parts:

| Part | Description |
|---|---|
| `lc-media-card-media` | The image box |
| `lc-media-card-image` | The image |
| `lc-media-card-scrim` | The gradient over the image |
| `lc-media-card-top` | The top-left wrapper |
| `lc-media-card-close` | The close button, when `closable` |
| `lc-media-card-bottom` | The wrapper over the scrim |
| `lc-media-card-body` | The wrapper under the image |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-media-card-background` | `var(--color-surface-dark, #e8eae6)` |
| `--lc-media-card-border-radius` | `var(--radius-box, 0.75rem)` |
| `--lc-media-card-bottom-color` | `#ffffff` |
| `--lc-media-card-close-background` | `rgba(8, 8, 7, 0.55)` |
| `--lc-media-card-close-border-radius` | `var(--radius-selector, 999px)` |
| `--lc-media-card-close-color` | `#fff` |
| `--lc-media-card-close-hover-background` | `rgba(8, 8, 7, 0.8)` |
| `--lc-media-card-close-padding` | `0.15rem` |
| `--lc-media-card-color` | `var(--text-color, #101210)` |
| `--lc-media-card-gap` | `0.625rem` |
| `--lc-media-card-inset` | `0.75rem` |
| `--lc-media-card-scrim` | `linear-gradient(to top, rgba(0, 0, 0, 0.62), rgba(0, 0, 0, 0) 55%)` |
| `--lc-media-card-shadow` | `var(--shadow-box, none)` |

### lc-menu

Class: `lc-menu`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-menu-active-background` | `color-mix(in srgb, var(--color-primary) 12%, transparent)` |
| `--lc-menu-active-color` | `var(--color-primary)` |
| `--lc-menu-item-font-size` | `var(--text-sm, 0.875rem)` |
| `--lc-menu-item-padding` | `0.5rem 0.75rem` |
| `--lc-menu-shadow` | `var(--shadow-md, 0 2px 8px rgba(0, 0, 0, 0.1))` |
| `--lc-sidebar-border-color` | `var(--color-surface-dark)` |
| `--lc-sidebar-item-active-background` | `var(--color-surface-darker)` |
| `--lc-sidebar-item-active-color` | `var(--text-color)` |
| `--lc-sidebar-item-active-font-weight` | `600` |
| `--lc-sidebar-item-border-radius` | `var(--radius-md, 0.5rem)` |
| `--lc-sidebar-item-color` | `var(--text-muted)` |
| `--lc-sidebar-item-font-weight` | `500` |
| `--lc-sidebar-item-gap` | `0.75rem` |
| `--lc-sidebar-item-hover-background` | `var(--color-surface-dark)` |
| `--lc-sidebar-item-hover-color` | `var(--text-color)` |
| `--lc-sidebar-item-padding` | `0.75rem 1rem` |
| `--lc-sidebar-nav-gap` | `0.25rem` |
| `--lc-sidebar-nav-padding` | `0` |
| `--lc-sidebar-nested-item-font-size` | `0.875rem` |
| `--lc-sidebar-nested-item-padding` | `0.375rem 1rem` |
| `--lc-sidebar-section-margin` | `0.5rem` |
| `--lc-sidebar-section-padding` | `1rem` |

### lc-message

Class: `lc-message`

Parts:

| Part | Description |
|---|---|
| `lc-message-bubble` | The message surface |
| `lc-message-author` | The speaker's name above the first message of a run |
| `lc-message-text` | The text |
| `lc-message-content` | The default slot |
| `lc-message-quote` | The quote slot |
| `lc-message-media` | The media slot |
| `lc-message-reactions` | The reactions slot |
| `lc-message-meta` | The time and delivery state row |
| `lc-message-time` | The formatted time |
| `lc-message-state` | The delivery state mark |
| `lc-message-retry` | The Retry button of a failed message |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-message-author-color` | `var(--lc-message-author-role-color, var(--text-secondary, #3f443f))` |
| `--lc-message-author-font-size` | `var(--text-xs, 0.75rem)` |
| `--lc-message-author-font-weight` | `var(--font-semibold, 600)` |
| `--lc-message-author-role-color` | `var(--text-secondary, #3f443f)` |
| `--lc-message-background` | `var(--color-surface, #ffffff)` |
| `--lc-message-border-color` | `transparent` |
| `--lc-message-border-end-end-radius` | `var(--lc-message-border-radius, var(--radius-box, 1rem))` |
| `--lc-message-border-end-start-radius` | `var(--lc-message-border-radius, var(--radius-box, 1rem))` |
| `--lc-message-border-radius` | `var(--radius-box, 1rem)` |
| `--lc-message-border-start-end-radius` | `var(--lc-message-border-radius, var(--radius-box, 1rem))` |
| `--lc-message-border-start-start-radius` | `var(--lc-message-border-radius, var(--radius-box, 1rem))` |
| `--lc-message-border-width` | `0` |
| `--lc-message-bubble-gap` | `0.375rem` |
| `--lc-message-color` | `var(--text-color, #101210)` |
| `--lc-message-failed-color` | `var(--color-danger, #dc2626)` |
| `--lc-message-first-margin-block-start` | `0.75rem` |
| `--lc-message-font-size` | `var(--text-sm, 0.9375rem)` |
| `--lc-message-line-height` | `1.45` |
| `--lc-message-max-width` | `min(80%, 34rem)` |
| `--lc-message-media-border-radius` | `var(--radius-md, 0.5rem)` |
| `--lc-message-meta-gap` | `0.25rem` |
| `--lc-message-meta-margin-block-start` | `0.25rem` |
| `--lc-message-mine-background` | `var(--color-primary, #101210)` |
| `--lc-message-mine-border-color` | `var(--lc-message-border-color, transparent)` |
| `--lc-message-mine-border-end-end-radius` | `var(--lc-message-mine-border-radius, var(--lc-message-border-radius, var(--radius-box, 1rem)))` |
| `--lc-message-mine-border-end-start-radius` | `var(--lc-message-mine-border-radius, var(--lc-message-border-radius, var(--radius-box, 1rem)))` |
| `--lc-message-mine-border-radius` | `var(--lc-message-border-radius, var(--radius-box, 1rem))` |
| `--lc-message-mine-border-start-end-radius` | `var(--lc-message-mine-border-radius, var(--lc-message-border-radius, var(--radius-box, 1rem)))` |
| `--lc-message-mine-border-start-start-radius` | `var(--lc-message-mine-border-radius, var(--lc-message-border-radius, var(--radius-box, 1rem)))` |
| `--lc-message-mine-color` | `var(--color-on-primary, #ffffff)` |
| `--lc-message-mine-shadow` | `var(--lc-message-shadow, var(--shadow-box, none))` |
| `--lc-message-padding-block` | `0.5rem` |
| `--lc-message-padding-inline` | `0.75rem` |
| `--lc-message-quote-border-color` | `var(--border-color, #d2d5d0)` |
| `--lc-message-quote-border-width` | `2px` |
| `--lc-message-quote-color` | `var(--text-muted, #6b7280)` |
| `--lc-message-quote-font-size` | `var(--text-xs, 0.75rem)` |
| `--lc-message-quote-padding-block` | `0.25rem` |
| `--lc-message-quote-padding-inline` | `0.5rem` |
| `--lc-message-reactions-gap` | `0.25rem` |
| `--lc-message-read-color` | `var(--color-primary, #101210)` |
| `--lc-message-retry-background` | `var(--color-surface, #ffffff)` |
| `--lc-message-retry-border-color` | `var(--border-color, #d2d5d0)` |
| `--lc-message-retry-border-radius` | `var(--radius-field, 0.375rem)` |
| `--lc-message-retry-border-width` | `1px` |
| `--lc-message-retry-color` | `var(--text-color, #101210)` |
| `--lc-message-retry-focus-color` | `var(--color-focus, var(--color-primary, #101210))` |
| `--lc-message-retry-font-size` | `var(--text-xs, 0.75rem)` |
| `--lc-message-retry-margin-block-start` | `0.25rem` |
| `--lc-message-retry-min-height` | `32px` |
| `--lc-message-retry-padding-block` | `0.25rem` |
| `--lc-message-retry-padding-inline` | `0.625rem` |
| `--lc-message-shadow` | `var(--shadow-box, none)` |
| `--lc-message-stack-margin-block-start` | `0.125rem` |
| `--lc-message-state-color` | `var(--lc-message-time-color, var(--text-muted, #6b7280))` |
| `--lc-message-time-color` | `var(--text-muted, #6b7280)` |
| `--lc-message-time-font-size` | `var(--text-xs, 0.6875rem)` |

### lc-message-list

Class: `lc-message-list`

Parts:

| Part | Description |
|---|---|
| `lc-message-list-viewport` | The scrolling box, role="log" |
| `lc-message-list-content` | The column inside it |
| `lc-message-list-loading` | The small busy mark at the top |
| `lc-message-list-jump` | The round jump-to-latest button |
| `lc-message-list-unread` | The badge with the unread count on that button |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-message-list-background` | `var(--canvas-background, transparent)` |
| `--lc-message-list-color` | `var(--text-color, #101210)` |
| `--lc-message-list-gap` | `0` |
| `--lc-message-list-jump-background` | `var(--color-surface, #ffffff)` |
| `--lc-message-list-jump-border-color` | `var(--border-color, #d2d5d0)` |
| `--lc-message-list-jump-border-radius` | `var(--radius-selector, 999px)` |
| `--lc-message-list-jump-border-width` | `1px` |
| `--lc-message-list-jump-color` | `var(--text-color, #101210)` |
| `--lc-message-list-jump-focus-color` | `var(--color-focus, var(--color-primary, #101210))` |
| `--lc-message-list-jump-inset-block` | `0.75rem` |
| `--lc-message-list-jump-inset-inline` | `0.75rem` |
| `--lc-message-list-jump-shadow` | `var(--shadow-md, 0 2px 8px rgba(16, 18, 16, 0.18))` |
| `--lc-message-list-jump-size` | `2.5rem` |
| `--lc-message-list-loading-inset` | `0.375rem` |
| `--lc-message-list-padding-block` | `0.75rem` |
| `--lc-message-list-padding-inline` | `0.75rem` |
| `--lc-message-list-scrollbar-width` | `auto` |
| `--lc-message-list-unread-background` | `var(--color-primary, #101210)` |
| `--lc-message-list-unread-color` | `var(--color-on-primary, #ffffff)` |

### lc-modal

Class: `lc-modal`

Parts:

| Part | Description |
|---|---|
| `lc-modal-dialog` | — |
| `lc-modal-header` | — |
| `lc-modal-close-button` | — |
| `lc-modal-body` | — |
| `lc-modal-footer` | — |
| `lc-modal-caption` | — |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-modal-background` | `var(--color-surface, #ffffff)` |
| `--lc-modal-body-color` | `var(--text-color)` |
| `--lc-modal-body-padding` | `1.5rem` |
| `--lc-modal-border-color` | `var(--color-surface-darker)` |
| `--lc-modal-border-radius` | `var(--radius-box, var(--radius-lg, 0.75rem))` |
| `--lc-modal-border-width` | `var(--border-width, 1px)` |
| `--lc-modal-caption-color` | `var(--text-muted)` |
| `--lc-modal-caption-font-weight` | `600` |
| `--lc-modal-caption-padding` | `1rem 1.5rem` |
| `--lc-modal-caption-size` | `var(--text-xs, 0.75rem)` |
| `--lc-modal-close-color` | `var(--text-color)` |
| `--lc-modal-close-hover-background-color` | `var(--color-surface-light, #f3f4f6)` |
| `--lc-modal-close-hover-color` | `var(--text-color)` |
| `--lc-modal-color` | `var(--text-color)` |
| `--lc-modal-footer-background` | `var(--color-surface-light, #f9fafb)` |
| `--lc-modal-footer-border-width` | `var(--border-width, 1px)` |
| `--lc-modal-footer-padding` | `1rem 1.5rem` |
| `--lc-modal-header-background` | `transparent` |
| `--lc-modal-header-border-width` | `var(--border-width, 1px)` |
| `--lc-modal-header-color` | `var(--text-color)` |
| `--lc-modal-header-font-size` | `var(--text-lg, 1.125rem)` |
| `--lc-modal-header-font-weight` | `var(--font-bold, 700)` |
| `--lc-modal-header-padding` | `1.25rem 1.5rem` |
| `--lc-modal-max-width` | `600px` |
| `--lc-modal-media-background` | `rgba(0, 0, 0, 0.92)` |
| `--lc-modal-media-border-radius` | `1rem` |
| `--lc-modal-media-button-background` | `rgba(255, 255, 255, 0.15)` |
| `--lc-modal-media-button-hover-background` | `rgba(255, 255, 255, 0.25)` |
| `--lc-modal-media-button-size` | `2.5rem` |
| `--lc-modal-media-caption-color` | `rgba(255, 255, 255, 0.6)` |
| `--lc-modal-media-color` | `#ffffff` |
| `--lc-modal-media-header-padding` | `1rem` |
| `--lc-modal-overlay` | `rgba(0, 0, 0, 0.5)` |
| `--lc-modal-shadow` | `var(--shadow-box, var(--shadow-xl, 0 25px 50px -12px rgb(0 0 0 / 0.25)))` |
| `--lc-modal-sheet-body-padding` | `0.5rem 1rem 1.25rem` |
| `--lc-modal-sheet-button-background` | `var(--color-surface-light, #f3f4f6)` |
| `--lc-modal-sheet-button-size` | `2.25rem` |
| `--lc-modal-sheet-header-padding` | `1rem 1rem 0.25rem` |
| `--lc-modal-sheet-radius` | `1.5rem 1.5rem 0 0` |
| `--lc-modal-width` | `90vw` |

### lc-month-picker

Class: `lc-month-picker`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-month-picker-color` | `var(--text-color, inherit)` |
| `--lc-month-picker-day-border-radius` | `0.75rem` |
| `--lc-month-picker-day-height` | `2.375rem` |
| `--lc-month-picker-disabled-opacity` | `0.3` |
| `--lc-month-picker-dot-color` | `var(--color-primary, currentColor)` |
| `--lc-month-picker-dot-size` | `4px` |
| `--lc-month-picker-font-size` | `0.8125rem` |
| `--lc-month-picker-font-weight` | `600` |
| `--lc-month-picker-head-gap` | `0.5rem` |
| `--lc-month-picker-hover-background` | `var(--color-surface-lighter, rgba(127, 127, 127, 0.12))` |
| `--lc-month-picker-nav-background` | `transparent` |
| `--lc-month-picker-nav-color` | `var(--text-color, inherit)` |
| `--lc-month-picker-nav-size` | `2rem` |
| `--lc-month-picker-outside-color` | `var(--text-muted, inherit)` |
| `--lc-month-picker-outside-opacity` | `0.45` |
| `--lc-month-picker-range-background` | `var(--color-primary-light, rgba(127, 127, 127, 0.2))` |
| `--lc-month-picker-range-color` | `var(--text-color, inherit)` |
| `--lc-month-picker-row-gap` | `0.125rem` |
| `--lc-month-picker-selected-background` | `var(--color-primary)` |
| `--lc-month-picker-selected-color` | `var(--color-on-primary, #ffffff)` |
| `--lc-month-picker-selected-font-weight` | `800` |
| `--lc-month-picker-title-color` | `var(--text-color, inherit)` |
| `--lc-month-picker-title-font-size` | `0.875rem` |
| `--lc-month-picker-title-font-weight` | `800` |
| `--lc-month-picker-today-color` | `var(--color-primary, currentColor)` |
| `--lc-month-picker-weekday-color` | `var(--text-muted, inherit)` |
| `--lc-month-picker-weekday-font-size` | `0.625rem` |
| `--lc-month-picker-weekday-font-weight` | `700` |

### lc-nav-item

Class: `lc-nav-item`

Parts:

| Part | Description |
|---|---|
| `lc-nav-item-container` | The main container element (button or anchor) |
| `lc-nav-item-icon` | The icon wrapper |
| `lc-nav-item-label` | The label wrapper |
| `lc-nav-item-badge` | The badge wrapper |
| `lc-nav-item-dot` | The dot on the icon's corner |
| `lc-nav-item-count` | — |
| `lc-nav-item-text` | — |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-nav-item-active-background` | `#111` |
| `--lc-nav-item-active-bar-color` | `var(--color-primary, currentColor)` |
| `--lc-nav-item-active-bar-width` | `0` |
| `--lc-nav-item-active-color` | `#fff` |
| `--lc-nav-item-active-font-weight` | `var(--font-semibold, 600)` |
| `--lc-nav-item-background` | `transparent` |
| `--lc-nav-item-badge-background` | `var(--color-surface-darker)` |
| `--lc-nav-item-badge-border-radius` | `var(--radius-md, 0.375rem)` |
| `--lc-nav-item-badge-color` | `var(--text-color, #fff)` |
| `--lc-nav-item-badge-font-size` | `var(--text-xs, 0.6rem)` |
| `--lc-nav-item-badge-padding` | `0.2rem 0.4rem` |
| `--lc-nav-item-border-radius` | `0` |
| `--lc-nav-item-color` | `var(--text-color, inherit)` |
| `--lc-nav-item-count-background` | `var(--color-primary, #e11d48)` |
| `--lc-nav-item-count-color` | `var(--color-on-primary, #fff)` |
| `--lc-nav-item-count-font-size` | `0.625rem` |
| `--lc-nav-item-count-font-weight` | `800` |
| `--lc-nav-item-count-offset-x` | `0.2rem` |
| `--lc-nav-item-count-offset-y` | `-1.1rem` |
| `--lc-nav-item-count-ring-color` | `var(--color-surface, #fff)` |
| `--lc-nav-item-count-ring-width` | `2px` |
| `--lc-nav-item-count-room` | `0.375rem` |
| `--lc-nav-item-count-size` | `1.125rem` |
| `--lc-nav-item-disabled-opacity` | `0.5` |
| `--lc-nav-item-dot-color` | `var(--color-primary, #e11d48)` |
| `--lc-nav-item-dot-offset-x` | `0.2rem` |
| `--lc-nav-item-dot-offset-y` | `-0.75rem` |
| `--lc-nav-item-dot-ring-color` | `var(--color-surface, #fff)` |
| `--lc-nav-item-dot-ring-width` | `2px` |
| `--lc-nav-item-dot-size` | `0.5rem` |
| `--lc-nav-item-font-size` | `var(--text-sm, 0.875rem)` |
| `--lc-nav-item-gap` | `0.75rem` |
| `--lc-nav-item-hover-background` | `var(--color-surface-dark, rgba(0, 0, 0, 0.05))` |
| `--lc-nav-item-hover-color` | `var(--text-color, inherit)` |
| `--lc-nav-item-indicator-color` | `var(--color-primary, currentColor)` |
| `--lc-nav-item-indicator-length` | `50%` |
| `--lc-nav-item-indicator-width` | `2px` |
| `--lc-nav-item-line-height` | `var(--leading-tight, 1.25rem)` |
| `--lc-nav-item-padding-x` | `0.75rem` |
| `--lc-nav-item-padding-y` | `0.5rem` |
| `--lc-nav-item-stacked-font-size` | `0.625rem` |
| `--lc-nav-item-stacked-gap` | `0.2rem` |
| `--lc-nav-item-stacked-padding-x` | `0.25rem` |
| `--lc-nav-item-stacked-padding-y` | `0.45rem` |

### lc-nav-tree

Class: `lc-nav-tree`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-nav-tree-active-background` | `color-mix(in srgb, var(--color-primary) 12%, transparent)` |
| `--lc-nav-tree-active-color` | `var(--color-primary)` |
| `--lc-nav-tree-border-radius` | `var(--radius-field, var(--radius-sm, 0.25rem))` |
| `--lc-nav-tree-color` | `var(--text-color)` |
| `--lc-nav-tree-font-size` | `var(--text-sm, 0.875rem)` |
| `--lc-nav-tree-group-color` | `var(--text-muted)` |
| `--lc-nav-tree-hover-background` | `var(--color-hover)` |
| `--lc-nav-tree-indent` | `1.5rem` |

### lc-navbar

Class: `lc-navbar`

Parts:

| Part | Description |
|---|---|
| `lc-navbar-container` | — |
| `lc-navbar-inner` | — |
| `lc-navbar-brand` | — |
| `lc-navbar-toggle` | — |
| `lc-navbar-menu` | — |
| `lc-navbar-start` | — |
| `lc-navbar-center` | — |
| `lc-navbar-end` | — |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-navbar-background` | `var(--color-surface)` |
| `--lc-navbar-border-color` | `var(--color-primary)` |
| `--lc-navbar-brand-color` | `var(--color-primary)` |
| `--lc-navbar-brand-font-size` | `var(--text-xl, 1.25rem)` |
| `--lc-navbar-brand-font-weight` | `var(--font-bold, 700)` |
| `--lc-navbar-brand-gap` | `0.75rem` |
| `--lc-navbar-collapsed-padding` | `0` |
| `--lc-navbar-collapsed-width` | `48px` |
| `--lc-navbar-height` | `auto` |
| `--lc-navbar-items-gap` | `1.5rem` |
| `--lc-navbar-max-width` | `100%` |
| `--lc-navbar-menu-gap` | `2rem` |
| `--lc-navbar-padding` | `var(--spacing-md, 0.75rem) var(--spacing-lg, 1rem)` |
| `--lc-navbar-shadow` | `none` |
| `--lc-navbar-start-margin` | `2rem` |
| `--lc-navbar-toggle-color` | `var(--color-primary)` |
| `--lc-navbar-toggle-hover-background` | `var(--color-hover)` |
| `--lc-navbar-width` | `auto` |

### lc-number-input

Class: `lc-number-input`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-input-background-color` | `var(--color-surface)` |
| `--lc-input-border-color` | `var(--color-primary)` |
| `--lc-input-border-radius` | `var(--radius-field, var(--radius-md))` |
| `--lc-input-color` | `var(--color-primary)` |
| `--lc-input-disabled-background-color` | `var(--color-surface-dark)` |
| `--lc-input-disabled-color` | `var(--text-muted)` |
| `--lc-input-focus-border-color` | `var(--color-primary)` |
| `--lc-input-focus-shadow` | `var(--shadow-focus, 0 0 0 3px color-mix(in srgb, var(--color-focus, var(--color-primary)) 15%, transparent))` |
| `--lc-input-font-size` | `var(--text-sm, 0.875rem)` |
| `--lc-input-hover-border-color` | `var(--color-hover)` |
| `--lc-input-line-height` | `var(--leading-normal, 1.5)` |
| `--lc-input-padding-x` | `0.75rem` |
| `--lc-input-padding-y` | `0.5rem` |
| `--lc-input-readonly-background-color` | `var(--color-surface-dark)` |
| `--lc-number-input-button-background` | `var(--color-hover)` |
| `--lc-number-input-button-color` | `var(--color-secondary)` |
| `--lc-number-input-button-hover-background` | `var(--color-surface-darker)` |
| `--lc-number-input-button-hover-color` | `var(--color-primary)` |
| `--lc-number-input-controls-gap` | `0.625rem` |
| `--lc-number-input-label-color` | `inherit` |
| `--lc-number-input-label-font-weight` | `600` |
| `--lc-number-input-label-size` | `0.875rem` |
| `--lc-number-input-label-tracking` | `normal` |
| `--lc-number-input-label-transform` | `none` |
| `--lc-number-input-padding-right` | `2.5rem` |
| `--lc-number-input-stepper-button-background` | `var(--canvas-background)` |
| `--lc-number-input-stepper-button-border-color` | `transparent` |
| `--lc-number-input-stepper-button-border-radius` | `999px` |
| `--lc-number-input-stepper-button-border-width` | `0` |
| `--lc-number-input-stepper-button-color` | `var(--text-color)` |
| `--lc-number-input-stepper-button-hover-background` | `var(--color-hover)` |
| `--lc-number-input-stepper-button-size` | `2.25rem` |
| `--lc-number-input-stepper-disabled-opacity` | `0.35` |
| `--lc-number-input-stepper-gap` | `0.75rem` |
| `--lc-number-input-unit-color` | `var(--text-muted)` |
| `--lc-number-input-value-color` | `inherit` |
| `--lc-number-input-value-font-weight` | `600` |
| `--lc-number-input-value-size` | `1rem` |
| `--lc-number-input-value-width` | `4.5rem` |

### lc-page

Class: `lc-page`

### lc-page-header

Class: `lc-page-header`

Parts:

| Part | Description |
|---|---|
| `lc-page-header-row` | The row |
| `lc-page-header-heading` | Crumbs, title and subtitle |
| `lc-page-header-crumbs` | The breadcrumbs |
| `lc-page-header-title` | The title |
| `lc-page-header-subtitle` | The subtitle |
| `lc-page-header-controls` | The controls wrapper |
| `lc-page-header-divider` | The rule between controls and tools, drawn only when tools are slotted |
| `lc-page-header-tools` | The tools wrapper |
| `lc-page-header-crumb-separator` | — |
| `lc-page-header-spacer` | — |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-page-header-background` | `transparent` |
| `--lc-page-header-border-color` | `var(--border-color, #d2d5d0)` |
| `--lc-page-header-crumb-color` | `var(--text-muted, #6b716b)` |
| `--lc-page-header-height` | `56px` |
| `--lc-page-header-padding` | `0 32px 0 40px` |
| `--lc-page-header-title-color` | `var(--text-color, #101210)` |
| `--lc-page-header-title-font-size` | `18px` |

### lc-pagination

Class: `lc-pagination`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-pagination-active-background` | `var(--color-primary, #fabd2f)` |
| `--lc-pagination-active-border-color` | `var(--lc-pagination-active-background, var(--color-primary, #fabd2f))` |
| `--lc-pagination-active-color` | `var(--color-inverse, #000)` |
| `--lc-pagination-active-font-weight` | `600` |
| `--lc-pagination-active-shadow` | `var(--lc-pagination-shadow, none)` |
| `--lc-pagination-background` | `transparent` |
| `--lc-pagination-border-color` | `var(--color-surface-dark, #444)` |
| `--lc-pagination-border-radius` | `var(--radius-md, 0.375rem)` |
| `--lc-pagination-border-width` | `var(--border-width, 1px)` |
| `--lc-pagination-button-padding` | `0.5rem` |
| `--lc-pagination-button-size` | `2rem` |
| `--lc-pagination-color` | `inherit` |
| `--lc-pagination-font-size` | `0.8125rem` |
| `--lc-pagination-font-weight` | `var(--control-weight, var(--font-medium, 500))` |
| `--lc-pagination-gap` | `0.25rem` |
| `--lc-pagination-hover-background` | `var(--color-surface-dark, #333)` |
| `--lc-pagination-hover-border-color` | `var(--color-surface-light, #555)` |
| `--lc-pagination-hover-shadow` | `var(--lc-pagination-shadow, none)` |
| `--lc-pagination-shadow` | `none` |

### lc-palette

Class: `lc-palette`

Parts:

| Part | Description |
|---|---|
| `lc-palette-stripes` | The rounded row |
| `lc-palette-stripe` | One colour |
| `lc-palette-line` | The label and meta line |
| `lc-palette-label` | The text on the left |
| `lc-palette-meta` | The text on the right |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-palette-background` | `var(--color-surface)` |
| `--lc-palette-border-radius` | `var(--radius-field, var(--radius-sm, 0.375rem))` |
| `--lc-palette-color` | `var(--text-muted)` |
| `--lc-palette-font-size` | `var(--text-xs, 0.6875rem)` |
| `--lc-palette-gap` | `0.375rem` |
| `--lc-palette-height` | `2.25rem` |
| `--lc-palette-hover-color` | `var(--border-color)` |
| `--lc-palette-ring-color` | `color-mix(in srgb, var(--text-color) 8%, transparent)` |
| `--lc-palette-selected-color` | `var(--color-primary)` |
| `--lc-palette-sm-height` | `1.5rem` |

### lc-panel

Class: `lc-panel`

Parts:

| Part | Description |
|---|---|
| `lc-panel-container` | — |
| `lc-panel-header` | — |
| `lc-panel-body` | — |
| `lc-panel-footer` | — |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-panel-background` | `var(--color-surface)` |
| `--lc-panel-body-padding` | `var(--spacing-lg, 1rem)` |
| `--lc-panel-border-color` | `var(--color-primary)` |
| `--lc-panel-border-radius` | `var(--radius-box, var(--radius-lg, 0.5rem))` |
| `--lc-panel-elevated-shadow` | `var(--shadow-box, var(--shadow-md, 0 2px 8px rgba(0, 0, 0, 0.1)))` |
| `--lc-panel-footer-background` | `inherit` |
| `--lc-panel-footer-border-color` | `var(--color-primary)` |
| `--lc-panel-footer-padding` | `var(--spacing-md, 0.75rem) var(--spacing-lg, 1rem)` |
| `--lc-panel-header-background` | `inherit` |
| `--lc-panel-header-border-color` | `var(--color-primary)` |
| `--lc-panel-header-color` | `inherit` |
| `--lc-panel-header-padding` | `var(--spacing-md, 0.75rem) var(--spacing-lg, 1rem)` |

### lc-pattern

Class: `lc-pattern`

### lc-pie-chart

Class: `lc-pie-chart`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-pie-chart-center-label-color` | `var(--text-color, #101210)` |
| `--lc-pie-chart-center-label-font-size` | `1.5rem` |
| `--lc-pie-chart-center-label-font-weight` | `700` |
| `--lc-pie-chart-center-sub-color` | `var(--text-muted, #6b716b)` |
| `--lc-pie-chart-center-sub-font-size` | `0.75rem` |

### lc-popover

Class: `lc-popover`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-popover-backdrop` | `none` |
| `--lc-popover-background` | `var(--color-surface-light, #3c3836)` |
| `--lc-popover-border-color` | `var(--color-surface, #504945)` |
| `--lc-popover-border-radius` | `var(--radius-box, var(--radius-md, 0.375rem))` |
| `--lc-popover-border-width` | `1px` |
| `--lc-popover-color` | `var(--text-color, default)` |
| `--lc-popover-max-width` | `400px` |
| `--lc-popover-min-width` | `250px` |
| `--lc-popover-padding` | `var(--spacing-md, 0.75rem)` |
| `--lc-popover-shadow` | `var(--shadow-box, 0 8px 16px rgba(0, 0, 0, 0.3))` |
| `--lc-popover-z` | `1100` |

### lc-pricing-card

Class: `lc-pricing-card`

### lc-pricing-table

Class: `lc-pricing-table`

### lc-progress-bar

Class: `lc-progress-bar`

Parts:

| Part | Description |
|---|---|
| `lc-progress-bar-container` | — |
| `lc-progress-bar-bar` | — |
| `lc-progress-bar-fill` | — |
| `lc-progress-bar-label` | — |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-progress-bar-background` | `var(--color-surface-dark, #e5e5e5)` |
| `--lc-progress-bar-border-color` | `transparent` |
| `--lc-progress-bar-border-radius` | `var(--radius-full, 9999px)` |
| `--lc-progress-bar-border-width` | `0` |
| `--lc-progress-bar-fill-background` | `var(--color-primary, #fabd2f)` |
| `--lc-progress-bar-height` | `1rem` |
| `--lc-progress-bar-lg-height` | `1.5rem` |
| `--lc-progress-bar-shadow` | `none` |
| `--lc-progress-bar-sm-height` | `0.5rem` |

### lc-prose

Class: `lc-prose`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-prose-leading` | `var(--leading-relaxed, 1.75)` |
| `--lc-prose-measure` | `65ch` |
| `--lc-prose-size` | `var(--text-lg, 1.125rem)` |

### lc-pull-indicator

Class: `lc-pull-indicator`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-pull-color` | `var(--text-color, currentColor)` |
| `--lc-pull-dot-duration` | `1.2s` |
| `--lc-pull-dot-index` | `0` |
| `--lc-pull-dot-size` | `5px` |
| `--lc-pull-indicator-background` | `var(--color-surface, #fff)` |
| `--lc-pull-indicator-color` | `var(--color-muted, #78716c)` |
| `--lc-pull-indicator-height` | `3rem` |
| `--lc-pull-indicator-progress` | `0` |
| `--lc-pull-indicator-pull` | `0px` |
| `--lc-pull-indicator-ready-color` | `var(--color-primary, #0f766e)` |
| `--lc-pull-indicator-shadow` | `var(--shadow-sm, 0 1px 2px rgba(0, 0, 0, 0.12))` |
| `--lc-pull-indicator-size` | `2.25rem` |
| `--lc-pull-indicator-transition-duration` | `0.2s` |
| `--lc-pull-ready-color` | `var(--color-primary, #0f766e)` |
| `--lc-pull-thickness` | `2px` |

### lc-radio

Class: `lc-radio`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-radio-background-color` | `var(--color-surface)` |
| `--lc-radio-border-color` | `var(--color-primary)` |
| `--lc-radio-checked-background-color` | `var(--color-primary)` |
| `--lc-radio-checked-border-color` | `var(--color-primary)` |
| `--lc-radio-disabled-background-color` | `var(--color-surface-dark)` |
| `--lc-radio-focus-outline-color` | `var(--color-focus, var(--color-primary))` |
| `--lc-radio-gap` | `0.5rem` |
| `--lc-radio-hover-border-color` | `var(--color-primary)` |
| `--lc-radio-label-color` | `var(--text-color)` |
| `--lc-radio-label-font-size` | `var(--text-sm, 0.875rem)` |
| `--lc-radio-size` | `1.125rem` |

### lc-radio-group

Class: `lc-radio-group`

Parts:

| Part | Description |
|---|---|
| `lc-radio-group-container` | — |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-radio-group-gap` | `0.75rem` |

### lc-rating

Class: `lc-rating`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-rating-color` | `var(--color-primary, #fabd2f)` |
| `--lc-rating-empty-color` | `var(--text-muted, #6b7280)` |

### lc-ruler

Class: `lc-ruler`

Parts:

| Part | Description |
|---|---|
| `lc-ruler-label` | — |
| `lc-ruler-tick` | — |
| `lc-ruler-text` | — |
| `lc-ruler-track` | — |
| `lc-ruler-mark` | — |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-ruler-active-color` | `var(--text-color, currentColor)` |
| `--lc-ruler-active-font-size` | `0.8125rem` |
| `--lc-ruler-active-font-weight` | `800` |
| `--lc-ruler-fade` | `22%` |
| `--lc-ruler-focus-color` | `var(--color-focus, currentColor)` |
| `--lc-ruler-font-size` | `0.6875rem` |
| `--lc-ruler-font-weight` | `700` |
| `--lc-ruler-height` | `3rem` |
| `--lc-ruler-major-color` | `color-mix(in srgb, currentColor 70%, transparent)` |
| `--lc-ruler-major-height` | `0.9rem` |
| `--lc-ruler-major-top` | `0.4rem` |
| `--lc-ruler-mark-color` | `var(--color-primary, currentColor)` |
| `--lc-ruler-mark-height` | `1.5rem` |
| `--lc-ruler-mark-width` | `2.5px` |
| `--lc-ruler-offset` | `0px` |
| `--lc-ruler-step` | `16px` |
| `--lc-ruler-text-color` | `var(--text-muted, currentColor)` |
| `--lc-ruler-text-top` | `1.6rem` |
| `--lc-ruler-tick-color` | `color-mix(in srgb, currentColor 35%, transparent)` |
| `--lc-ruler-tick-height` | `0.5rem` |
| `--lc-ruler-tick-top` | `0.6rem` |
| `--lc-ruler-tick-width` | `1px` |
| `--lc-ruler-transition` | `160ms ease-out` |

### lc-scrim

Class: `lc-scrim`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-scrim-background` | `var(--canvas-backdrop, rgba(0, 0, 0, 0.5))` |
| `--lc-scrim-blur` | `2px` |
| `--lc-scrim-transition-duration` | `0.2s` |
| `--lc-scrim-z-index` | `900` |

### lc-scroller

Class: `lc-scroller`

Parts:

| Part | Description |
|---|---|
| `lc-scroller-track` | The scrolling container. |
| `lc-scroller-nav` | Either chevron button. |
| `lc-scroller-prev` | — |
| `lc-scroller-next` | — |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-scroller-align` | `center` |
| `--lc-scroller-gap` | `0.75rem` |
| `--lc-scroller-height` | `auto` |
| `--lc-scroller-nav-background` | `var(--color-surface, #fff)` |
| `--lc-scroller-nav-color` | `var(--text-color, #111)` |
| `--lc-scroller-nav-inset` | `0.25rem` |
| `--lc-scroller-nav-shadow` | `0 2px 8px rgba(0, 0, 0, 0.18)` |
| `--lc-scroller-nav-size` | `2rem` |
| `--lc-scroller-pad` | `0` |
| `--lc-scroller-pad-block` | `0` |

### lc-search

Class: `lc-search`

Parts:

| Part | Description |
|---|---|
| `lc-search-trigger` | — |
| `lc-search-field` | — |
| `lc-search-clear` | — |
| `lc-search-leading` | — |
| `lc-search-trailing` | — |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-input-background` | `var(--color-surface)` |
| `--lc-input-border-color` | `var(--border-color)` |
| `--lc-input-border-radius` | `var(--radius-field, var(--radius-md, 0.375rem))` |
| `--lc-input-color` | `var(--text-color, inherit)` |
| `--lc-input-font-size` | `var(--text-sm, 0.875rem)` |
| `--lc-input-height` | `2.5rem` |
| `--lc-input-padding-x` | `0.75rem` |
| `--lc-input-placeholder` | `var(--text-muted)` |
| `--lc-search-active-result-background` | `var(--color-hover, var(--color-surface-dark))` |
| `--lc-search-aside-padding-x` | `0.75rem` |
| `--lc-search-background` | `var(--lc-input-background, var(--color-surface))` |
| `--lc-search-border-color` | `var(--lc-input-border-color, var(--border-color))` |
| `--lc-search-border-radius` | `var(--lc-input-border-radius, var(--radius-field, var(--radius-md, 0.375rem)))` |
| `--lc-search-border-width` | `1px` |
| `--lc-search-collapsed-width` | `var(--lc-search-height, var(--lc-input-height, 2.5rem))` |
| `--lc-search-color` | `var(--lc-input-color, var(--text-color, inherit))` |
| `--lc-search-dropdown-background` | `var(--color-surface-light)` |
| `--lc-search-dropdown-border-color` | `var(--border-color)` |
| `--lc-search-dropdown-border-radius` | `var(--radius-lg, 0.75rem)` |
| `--lc-search-dropdown-max-height` | `24rem` |
| `--lc-search-dropdown-min-width` | `0` |
| `--lc-search-dropdown-offset` | `0.375rem` |
| `--lc-search-dropdown-padding` | `0.375rem` |
| `--lc-search-dropdown-shadow` | `var(--shadow-md, 0 4px 6px -1px rgb(0 0 0 / 0.1))` |
| `--lc-search-dropdown-z` | `50` |
| `--lc-search-empty-color` | `var(--text-muted)` |
| `--lc-search-empty-padding` | `1rem` |
| `--lc-search-empty-size` | `var(--text-sm, 0.875rem)` |
| `--lc-search-focus-border-color` | `var(--color-primary)` |
| `--lc-search-font-size` | `var(--lc-input-font-size, var(--text-sm, 0.875rem))` |
| `--lc-search-group-color` | `var(--text-muted)` |
| `--lc-search-group-font-weight` | `700` |
| `--lc-search-group-padding` | `0.5rem 0.5rem 0.25rem` |
| `--lc-search-group-size` | `0.625rem` |
| `--lc-search-height` | `var(--lc-input-height, 2.5rem)` |
| `--lc-search-hint-color` | `var(--text-muted)` |
| `--lc-search-hint-size` | `var(--text-xs, 0.75rem)` |
| `--lc-search-icon-color` | `var(--text-muted)` |
| `--lc-search-icon-offset` | `0.75rem` |
| `--lc-search-inline-max-height` | `60vh` |
| `--lc-search-line-height` | `1.5` |
| `--lc-search-padding-x` | `var(--lc-input-padding-x, 0.75rem)` |
| `--lc-search-placeholder` | `var(--lc-input-placeholder, var(--text-muted))` |
| `--lc-search-result-border-radius` | `var(--radius-md, 0.5rem)` |
| `--lc-search-result-gap` | `0.75rem` |
| `--lc-search-result-padding` | `0.5rem` |
| `--lc-search-title-color` | `var(--text-color)` |
| `--lc-search-title-font-weight` | `600` |
| `--lc-search-title-size` | `var(--text-sm, 0.875rem)` |
| `--lc-search-transition` | `220ms ease` |

### lc-section

Class: `lc-section`

Parts:

| Part | Description |
|---|---|
| `lc-section-container` | — |
| `lc-section-inner` | — |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-section-max-width` | `1024px` |
| `--lc-section-padding` | `var(--spacing-xl, 1.5rem) var(--spacing-lg, 1rem)` |

### lc-segmented

Class: `lc-segmented`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-segmented-border-radius` | `999px` |
| `--lc-segmented-color` | `var(--text-muted, inherit)` |
| `--lc-segmented-count-color` | `currentColor` |
| `--lc-segmented-count-opacity` | `0.6` |
| `--lc-segmented-count-weight` | `var(--font-semibold, 600)` |
| `--lc-segmented-font-size` | `0.8125rem` |
| `--lc-segmented-font-weight` | `var(--control-weight, var(--font-semibold, 600))` |
| `--lc-segmented-gap` | `0.125rem` |
| `--lc-segmented-hover-background` | `transparent` |
| `--lc-segmented-hover-color` | `var(--text-color, inherit)` |
| `--lc-segmented-letter-spacing` | `normal` |
| `--lc-segmented-line-height` | `1.25` |
| `--lc-segmented-option-flex` | `1 1 auto` |
| `--lc-segmented-option-min-height` | `auto` |
| `--lc-segmented-option-padding` | `0.375rem 0.875rem` |
| `--lc-segmented-selected-background` | `var(--color-primary)` |
| `--lc-segmented-selected-color` | `var(--color-on-primary, #ffffff)` |
| `--lc-segmented-selected-font-weight` | `var(--lc-segmented-font-weight, var(--control-weight, var(--font-semibold, 600)))` |
| `--lc-segmented-text-transform` | `none` |
| `--lc-segmented-track-backdrop` | `none` |
| `--lc-segmented-track-background` | `var(--color-surface-lighter, rgba(127, 127, 127, 0.16))` |
| `--lc-segmented-track-border-color` | `transparent` |
| `--lc-segmented-track-border-width` | `0` |
| `--lc-segmented-track-padding` | `0.1875rem` |
| `--lc-segmented-track-shadow` | `none` |

### lc-select

Class: `lc-select`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-input-background` | `var(--color-surface-light, #ffffff)` |
| `--lc-input-border-color` | `var(--border-color, var(--color-surface, #e5e7eb))` |
| `--lc-input-border-radius` | `var(--radius-field, var(--radius-md, 0.375rem))` |
| `--lc-input-border-width` | `var(--border-width, 1px)` |
| `--lc-input-color` | `var(--text-color, inherit)` |
| `--lc-input-disabled-background` | `var(--color-surface-dark)` |
| `--lc-input-error-border-color` | `var(--color-danger)` |
| `--lc-input-focus-border-color` | `var(--color-primary)` |
| `--lc-input-focus-shadow` | `0 0 0 3px rgba(250, 189, 47, 0.1)` |
| `--lc-input-font-size` | `var(--text-sm, 0.875rem)` |
| `--lc-input-font-weight` | `var(--font-normal, 400)` |
| `--lc-input-height` | `2.5rem` |
| `--lc-input-hover-border-color` | `var(--color-primary-light)` |
| `--lc-input-icon` | `var(--text-muted)` |
| `--lc-input-label-color` | `var(--text-color, #1a1a1a)` |
| `--lc-input-label-font-size` | `var(--text-sm, 0.875rem)` |
| `--lc-input-label-font-weight` | `var(--font-semibold, 600)` |
| `--lc-input-label-letter-spacing` | `0` |
| `--lc-input-label-margin` | `0.5rem` |
| `--lc-input-label-text-transform` | `none` |
| `--lc-input-padding-x` | `0.75rem` |
| `--lc-input-padding-y` | `0.5rem` |
| `--lc-input-placeholder` | `var(--text-muted, #9ca3af)` |
| `--lc-input-shadow` | `var(--shadow-field, var(--shadow-sm, 0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)))` |
| `--lc-select-arrow-color` | `var(--lc-input-icon, var(--text-muted))` |
| `--lc-select-arrow-size` | `1rem` |
| `--lc-select-background` | `var(--lc-input-background, var(--color-surface-light, #ffffff))` |
| `--lc-select-border-color` | `var(--lc-input-border-color, var(--border-color, var(--color-surface, #e5e7eb)))` |
| `--lc-select-border-radius` | `var(--lc-input-border-radius, var(--radius-field, var(--radius-md, 0.375rem)))` |
| `--lc-select-border-width` | `var(--lc-input-border-width, var(--border-width, 1px))` |
| `--lc-select-check-color` | `var(--color-primary)` |
| `--lc-select-color` | `var(--lc-input-color, var(--text-color, inherit))` |
| `--lc-select-count-color` | `var(--text-muted, #6b7280)` |
| `--lc-select-count-font-size` | `var(--text-xs, 0.75rem)` |
| `--lc-select-count-font-weight` | `var(--font-semibold, 600)` |
| `--lc-select-disabled-background` | `var(--lc-input-disabled-background, var(--color-surface-dark))` |
| `--lc-select-disabled-color` | `var(--text-muted)` |
| `--lc-select-disabled-opacity` | `0.6` |
| `--lc-select-dropdown-background` | `var(--color-surface-light, #fff)` |
| `--lc-select-dropdown-border-color` | `var(--color-surface-dark, #e5e7eb)` |
| `--lc-select-dropdown-border-radius` | `var(--lc-select-border-radius, var(--lc-input-border-radius, var(--radius-md, 0.375rem)))` |
| `--lc-select-dropdown-max-height` | `16rem` |
| `--lc-select-dropdown-offset` | `0.25rem` |
| `--lc-select-dropdown-padding` | `0.25rem` |
| `--lc-select-dropdown-scroll-margin` | `0.5rem` |
| `--lc-select-focus-border-color` | `var(--lc-input-focus-border-color, var(--color-primary))` |
| `--lc-select-focus-shadow` | `var(--lc-input-focus-shadow, 0 0 0 3px rgba(250, 189, 47, 0.1))` |
| `--lc-select-font-size` | `var(--lc-input-font-size, var(--text-sm, 0.875rem))` |
| `--lc-select-font-weight` | `var(--lc-input-font-weight, var(--font-normal, 400))` |
| `--lc-select-height` | `var(--lc-input-height, 2.5rem)` |
| `--lc-select-hover-border-color` | `var(--lc-input-hover-border-color, var(--color-primary-light))` |
| `--lc-select-hover-option-background` | `var(--color-surface-dark, #f3f4f6)` |
| `--lc-select-line-height` | `1.5` |
| `--lc-select-option-background` | `var(--color-surface-light)` |
| `--lc-select-option-border-radius` | `var(--radius-sm, 0.25rem)` |
| `--lc-select-option-checked-background` | `var(--color-primary)` |
| `--lc-select-option-checked-color` | `var(--color-inverse)` |
| `--lc-select-option-color` | `var(--text-color)` |
| `--lc-select-option-gap` | `0.5rem` |
| `--lc-select-padding-x` | `var(--lc-input-padding-x, 0.75rem)` |
| `--lc-select-padding-y` | `var(--lc-input-padding-y, 0.5rem)` |
| `--lc-select-placeholder` | `var(--lc-input-placeholder, var(--text-muted, #9ca3af))` |
| `--lc-select-required-color` | `var(--color-warning)` |
| `--lc-select-shadow` | `var(--lc-input-shadow, var(--shadow-field, var(--shadow-sm, 0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1))))` |
| `--lc-select-tags-gap` | `0.375rem` |
| `--lc-select-tags-input-height` | `2rem` |
| `--lc-select-tags-input-padding-x` | `0.375rem` |
| `--lc-select-tags-padding` | `0.375rem` |
| `--lc-select-transition` | `border-color 0.2s ease, background-color 0.2s ease, box-shadow 0.15s ease, transform 0.15s ease` |
| `--lc-select-width` | `auto` |

### lc-setting-row

Class: `lc-setting-row`

Parts:

| Part | Description |
|---|---|
| `lc-setting-row-row` | — |
| `lc-setting-row-icon` | — |
| `lc-setting-row-text` | — |
| `lc-setting-row-label` | — |
| `lc-setting-row-description` | — |
| `lc-setting-row-control` | — |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-setting-row-background` | `transparent` |
| `--lc-setting-row-border-color` | `var(--border-color)` |
| `--lc-setting-row-border-width` | `var(--border-width, 1px)` |
| `--lc-setting-row-control-gap` | `var(--spacing-sm, 0.5rem)` |
| `--lc-setting-row-control-min-width` | `0` |
| `--lc-setting-row-description-color` | `var(--text-muted)` |
| `--lc-setting-row-description-font-size` | `var(--text-xs, 0.75rem)` |
| `--lc-setting-row-description-line-height` | `1.4` |
| `--lc-setting-row-gap` | `var(--spacing-md, 0.75rem)` |
| `--lc-setting-row-icon-color` | `var(--text-muted)` |
| `--lc-setting-row-icon-size` | `18px` |
| `--lc-setting-row-label-color` | `var(--text-color)` |
| `--lc-setting-row-label-font-size` | `var(--text-sm, 0.875rem)` |
| `--lc-setting-row-label-font-weight` | `var(--control-weight, var(--font-medium, 500))` |
| `--lc-setting-row-label-line-height` | `1.4` |
| `--lc-setting-row-min-height` | `auto` |
| `--lc-setting-row-padding` | `var(--spacing-md, 0.75rem) var(--spacing-lg, 1rem)` |
| `--lc-setting-row-text-gap` | `0.125rem` |

### lc-showcase-section

Class: `lc-showcase-section`

### lc-sidebar

Class: `lc-sidebar`

Parts:

| Part | Description |
|---|---|
| `lc-sidebar-header` | — |
| `lc-sidebar-toggle` | — |
| `lc-sidebar-content` | — |
| `lc-sidebar-footer` | — |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-sidebar-background` | `var(--color-surface, #ffffff)` |
| `--lc-sidebar-border-color` | `var(--border-color, #e5e7eb)` |
| `--lc-sidebar-border-radius` | `0` |
| `--lc-sidebar-border-width` | `var(--border-width, 1px)` |
| `--lc-sidebar-collapsed-width` | `80px` |
| `--lc-sidebar-content-padding` | `0.5rem 0` |
| `--lc-sidebar-footer-background` | `transparent` |
| `--lc-sidebar-footer-border-width` | `var(--lc-sidebar-border-width, var(--border-width, 1px))` |
| `--lc-sidebar-footer-padding` | `1rem` |
| `--lc-sidebar-header-background` | `transparent` |
| `--lc-sidebar-header-border-width` | `var(--lc-sidebar-border-width, var(--border-width, 1px))` |
| `--lc-sidebar-header-font-weight` | `inherit` |
| `--lc-sidebar-header-min-height` | `auto` |
| `--lc-sidebar-header-padding` | `1rem` |
| `--lc-sidebar-item-active-background` | `#000000` |
| `--lc-sidebar-item-active-color` | `#ffffff` |
| `--lc-sidebar-item-active-font-weight` | `600` |
| `--lc-sidebar-item-border-radius` | `var(--radius-md, 0.5rem)` |
| `--lc-sidebar-item-color` | `var(--text-muted, #6b7280)` |
| `--lc-sidebar-item-font-weight` | `500` |
| `--lc-sidebar-item-gap` | `0.75rem` |
| `--lc-sidebar-item-hover-background` | `#f5f5f5` |
| `--lc-sidebar-item-hover-color` | `var(--text-color, #1a1a1a)` |
| `--lc-sidebar-item-padding` | `0.75rem 1rem` |
| `--lc-sidebar-nav-gap` | `0.25rem` |
| `--lc-sidebar-nav-padding` | `0 0.75rem` |
| `--lc-sidebar-nested-indent` | `1rem` |
| `--lc-sidebar-nested-item-font-size` | `0.875rem` |
| `--lc-sidebar-nested-item-padding` | `0.5rem 1rem` |
| `--lc-sidebar-section-margin` | `0.5rem` |
| `--lc-sidebar-section-padding` | `1rem` |
| `--lc-sidebar-section-title-font-weight` | `600` |
| `--lc-sidebar-section-title-padding` | `0.5rem 1rem` |
| `--lc-sidebar-shadow` | `none` |
| `--lc-sidebar-toggle-background` | `transparent` |
| `--lc-sidebar-toggle-border-radius` | `var(--radius-md, 0.5rem)` |
| `--lc-sidebar-toggle-color` | `var(--text-muted, #6b7280)` |
| `--lc-sidebar-toggle-hover-background` | `var(--color-hover, #f5f5f5)` |
| `--lc-sidebar-toggle-hover-color` | `var(--text-color, #1a1a1a)` |
| `--lc-sidebar-width` | `256px` |

### lc-sidebar-section

Class: `lc-sidebar-section`

Parts:

| Part | Description |
|---|---|
| `lc-sidebar-section-label` | — |
| `lc-sidebar-section-header` | — |
| `lc-sidebar-section-heading` | — |
| `lc-sidebar-section-toggle` | — |
| `lc-sidebar-section-chevron` | — |
| `lc-sidebar-section-actions` | — |
| `lc-sidebar-section-body` | — |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-sidebar-section-body-max-height` | `38vh` |
| `--lc-sidebar-section-body-padding` | `0 4px 8px` |
| `--lc-sidebar-section-border-color` | `var(--border-color, rgba(128, 128, 128, 0.2))` |
| `--lc-sidebar-section-header-color` | `var(--text-muted, #888)` |
| `--lc-sidebar-section-header-font-size` | `10px` |
| `--lc-sidebar-section-header-font-weight` | `700` |
| `--lc-sidebar-section-header-letter-spacing` | `0.07em` |
| `--lc-sidebar-section-header-padding` | `7px 10px 5px` |
| `--lc-sidebar-section-header-transform` | `uppercase` |

### lc-site-header

Class: `lc-site-header`

### lc-skeleton

Class: `lc-skeleton`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-skeleton-background` | `var(--color-surface-darker)` |
| `--lc-skeleton-border-radius` | `var(--radius-sm, 0.25rem)` |
| `--lc-skeleton-gap` | `0.5rem` |
| `--lc-skeleton-rounded-border-radius` | `var(--radius-lg, 0.5rem)` |
| `--lc-skeleton-shimmer-color` | `rgba(255, 255, 255, 0.1)` |

### lc-slider

Class: `lc-slider`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-slider-border-radius` | `var(--radius-full, 9999px)` |
| `--lc-slider-fill` | `50%` |
| `--lc-slider-fill-color` | `var(--color-primary, #fabd2f)` |
| `--lc-slider-height` | `1.5rem` |
| `--lc-slider-step-background` | `var(--color-surface-lighter, #e9e6dd)` |
| `--lc-slider-thumb-background` | `#ffffff` |
| `--lc-slider-thumb-border-radius` | `var(--radius-full, 9999px)` |
| `--lc-slider-thumb-border-width` | `0.25rem` |
| `--lc-slider-thumb-shadow` | `var(--shadow-sm, 0 1px 2px rgba(0,0,0,0.1))` |
| `--lc-slider-thumb-size` | `1.5rem` |
| `--lc-slider-track-background` | `var(--color-surface-lighter, #d5d0c4)` |
| `--lc-slider-track-h` | `0.5rem` |

### lc-sparkline

Class: `lc-sparkline`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-sparkline-area-opacity-top` | `0.28` |
| `--lc-sparkline-color` | `var(--lc-sparkline-variant-color, var(--color-primary))` |
| `--lc-sparkline-variant-color` | `var(--color-primary)` |
| `--lc-sparkline-width` | `1.5` |

### lc-spinner

Class: `lc-spinner`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-spinner-color` | `var(--color-primary)` |
| `--lc-spinner-size` | `2rem` |

### lc-split-pane

Class: `lc-split-pane`

Parts:

| Part | Description |
|---|---|
| `lc-split-pane-primary` | Primary panel container |
| `lc-split-pane-divider` | Divider between panels |
| `lc-split-pane-secondary` | Secondary panel container |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-split-pane-divider-active-background` | `var(--color-primary, #fabd2f)` |
| `--lc-split-pane-divider-background` | `var(--color-surface, #504945)` |
| `--lc-split-pane-divider-hover-background` | `var(--color-primary, #fabd2f)` |
| `--lc-split-pane-divider-size` | `4px` |
| `--lc-split-pane-panel-background` | `var(--color-surface-darker, #282828)` |

### lc-stat

Class: `lc-stat`

Parts:

| Part | Description |
|---|---|
| `lc-stat-figure` | Container for the figure slot |
| `lc-stat-body` | Container for title, value, and description |
| `lc-stat-title` | The stat title/label |
| `lc-stat-value` | The main stat value (hero element) |
| `lc-stat-desc` | Description text below the value |
| `lc-stat-headline` | The row holding the value and the delta pill, when `delta` is set |
| `lc-stat-delta` | The delta pill; also `delta-up`, `delta-down` or `delta-flat` by `trend` |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-stat-background` | `transparent` |
| `--lc-stat-border-color` | `transparent` |
| `--lc-stat-border-radius` | `0` |
| `--lc-stat-border-width` | `0` |
| `--lc-stat-delta-background` | `color-mix(in srgb, var(--text-color, #101210), transparent 92%)` |
| `--lc-stat-delta-border-radius` | `999px` |
| `--lc-stat-delta-color` | `var(--text-secondary, #3f443f)` |
| `--lc-stat-delta-down-background` | `var(--color-danger-surface, color-mix(in srgb, var(--color-danger, #dc2626), transparent 88%))` |
| `--lc-stat-delta-down-color` | `var(--color-danger-text, var(--color-danger, #dc2626))` |
| `--lc-stat-delta-font-size` | `var(--text-xs, 0.75rem)` |
| `--lc-stat-delta-font-weight` | `var(--font-semibold, 600)` |
| `--lc-stat-delta-padding` | `2px 7px` |
| `--lc-stat-delta-up-background` | `var(--color-success-surface, color-mix(in srgb, var(--color-success, #15803d), transparent 88%))` |
| `--lc-stat-delta-up-color` | `var(--color-success-text, var(--color-success, #15803d))` |
| `--lc-stat-desc-color` | `var(--text-color)` |
| `--lc-stat-desc-font-size` | `var(--text-sm, 0.875rem)` |
| `--lc-stat-desc-font-weight` | `inherit` |
| `--lc-stat-desc-letter-spacing` | `normal` |
| `--lc-stat-desc-opacity` | `0.6` |
| `--lc-stat-desc-transform` | `none` |
| `--lc-stat-figure-size` | `2.5rem` |
| `--lc-stat-gap` | `var(--spacing-md, 0.75rem)` |
| `--lc-stat-headline-gap` | `0.5rem` |
| `--lc-stat-padding` | `var(--spacing-lg, 1rem)` |
| `--lc-stat-shadow` | `none` |
| `--lc-stat-title-color` | `var(--text-color)` |
| `--lc-stat-title-font-size` | `var(--text-sm, 0.875rem)` |
| `--lc-stat-title-font-weight` | `var(--font-normal, 400)` |
| `--lc-stat-title-letter-spacing` | `normal` |
| `--lc-stat-title-opacity` | `0.7` |
| `--lc-stat-title-transform` | `none` |
| `--lc-stat-value-color` | `var(--text-color)` |
| `--lc-stat-value-font-size` | `var(--text-3xl, 1.875rem)` |
| `--lc-stat-value-font-weight` | `var(--font-extrabold, 800)` |

### lc-stats-section

Class: `lc-stats-section`

### lc-stepper

Class: `lc-stepper`

Parts:

| Part | Description |
|---|---|
| `lc-stepper-steps` | — |
| `lc-stepper-step` | — |
| `lc-stepper-dot` | — |
| `lc-stepper-text` | — |
| `lc-stepper-label` | — |
| `lc-stepper-description` | — |
| `lc-stepper-error` | — |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-stepper-active-border-color` | `var(--color-primary, #3b82f6)` |
| `--lc-stepper-active-color` | `var(--color-primary, #3b82f6)` |
| `--lc-stepper-active-label-color` | `var(--text-color, inherit)` |
| `--lc-stepper-connector-background` | `var(--border-color, #e5e7eb)` |
| `--lc-stepper-connector-height` | `2px` |
| `--lc-stepper-connector-inset` | `0.25rem` |
| `--lc-stepper-description-color` | `var(--text-muted, #6b716b)` |
| `--lc-stepper-description-font-size` | `var(--text-xs, 0.75rem)` |
| `--lc-stepper-done-background` | `var(--color-primary, #3b82f6)` |
| `--lc-stepper-done-border-color` | `var(--color-primary, #3b82f6)` |
| `--lc-stepper-done-color` | `var(--color-on-primary, var(--color-inverse, #ffffff))` |
| `--lc-stepper-done-label-color` | `var(--text-color, inherit)` |
| `--lc-stepper-dot-background` | `var(--color-surface, #ffffff)` |
| `--lc-stepper-dot-border-color` | `var(--border-color, #e5e7eb)` |
| `--lc-stepper-dot-border-radius` | `var(--radius-full, 9999px)` |
| `--lc-stepper-dot-border-width` | `2px` |
| `--lc-stepper-dot-color` | `var(--text-muted, #6b7280)` |
| `--lc-stepper-dot-font-size` | `var(--text-xs, 0.75rem)` |
| `--lc-stepper-dot-size` | — |
| `--lc-stepper-error-color` | `var(--color-danger, #ef4444)` |
| `--lc-stepper-error-font-size` | `var(--text-sm, 0.875rem)` |
| `--lc-stepper-error-margin` | `0.625rem 0 0` |
| `--lc-stepper-failed-background` | `var(--color-danger, #ef4444)` |
| `--lc-stepper-failed-border-color` | `var(--color-danger, #ef4444)` |
| `--lc-stepper-failed-color` | `var(--color-on-danger, var(--color-inverse, #ffffff))` |
| `--lc-stepper-failed-label-color` | `var(--color-danger, #ef4444)` |
| `--lc-stepper-gap` | `0.375rem` |
| `--lc-stepper-label-color` | `var(--text-muted, #6b7280)` |
| `--lc-stepper-label-font-size` | `var(--text-sm, 0.875rem)` |
| `--lc-stepper-pending-border-color` | `var(--border-color, #d2d5d0)` |
| `--lc-stepper-reached-connector-background` | `var(--color-primary, #3b82f6)` |
| `--lc-stepper-vertical-current-border-color` | `var(--text-color, #101210)` |
| `--lc-stepper-vertical-done-background` | `var(--color-success, #15803d)` |
| `--lc-stepper-vertical-done-color` | `var(--color-inverse, #ffffff)` |
| `--lc-stepper-vertical-dot-size` | `16px` |
| `--lc-stepper-vertical-gap` | `0.875rem` |

### lc-steps-section

Class: `lc-steps-section`

### lc-stories

Class: `lc-stories`

### lc-story-circle

Class: `lc-story-circle`

Parts:

| Part | Description |
|---|---|
| `lc-story-circle-badge` | — |
| `lc-story-circle-media` | — |
| `lc-story-circle-label` | — |
| `lc-story-circle-sub` | — |
| `lc-story-circle-hit` | — |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-story-circle-background` | `var(--canvas-background, #fff)` |
| `--lc-story-circle-badge-background` | `var(--text-color, #111)` |
| `--lc-story-circle-badge-color` | `var(--color-surface, #fff)` |
| `--lc-story-circle-badge-font-size` | `11px` |
| `--lc-story-circle-badge-font-weight` | `700` |
| `--lc-story-circle-badge-size` | `22px` |
| `--lc-story-circle-border-radius` | `0.75rem` |
| `--lc-story-circle-gap` | `0.375rem` |
| `--lc-story-circle-label-color` | `var(--text-color, inherit)` |
| `--lc-story-circle-label-font-size` | `12px` |
| `--lc-story-circle-label-font-weight` | `700` |
| `--lc-story-circle-masked-background` | `var(--color-surface-lighter, rgba(127, 127, 127, 0.16))` |
| `--lc-story-circle-masked-color` | `var(--text-muted, inherit)` |
| `--lc-story-circle-masked-ring-color` | `var(--border-control, rgba(127, 127, 127, 0.5))` |
| `--lc-story-circle-masked-ring-width` | `2px` |
| `--lc-story-circle-media-border` | `0` |
| `--lc-story-circle-ring-gap` | `3px` |
| `--lc-story-circle-ring-width` | `2.5px` |
| `--lc-story-circle-size` | — |
| `--lc-story-circle-sub-color` | `var(--text-muted, inherit)` |
| `--lc-story-circle-sub-font-size` | `10.5px` |
| `--lc-story-circle-sub-font-weight` | `600` |
| `--lc-story-circle-width` | `72px` |

### lc-swipe-deck

Class: `lc-swipe-deck`

Parts:

| Part | Description |
|---|---|
| `lc-swipe-deck-empty` | — |
| `lc-swipe-deck-card` | — |
| `lc-swipe-deck-tint` | — |
| `lc-swipe-deck-stage` | — |
| `lc-swipe-deck-footer` | — |
| `lc-swipe-deck-actions` | — |
| `lc-swipe-deck-action` | — |
| `lc-swipe-deck-skip` | — |
| `lc-swipe-deck-counter` | — |
| `lc-swipe-deck-save` | — |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-swipe-deck-action-background` | `var(--color-surface, #fff)` |
| `--lc-swipe-deck-action-border-color` | `var(--border-control, rgba(0, 0, 0, 0.16))` |
| `--lc-swipe-deck-action-gap` | `1.5rem` |
| `--lc-swipe-deck-action-shadow` | `var(--shadow-md, 0 4px 12px rgba(0, 0, 0, 0.08))` |
| `--lc-swipe-deck-action-size` | `3.25rem` |
| `--lc-swipe-deck-border-radius` | `1.5rem` |
| `--lc-swipe-deck-card-background` | `var(--color-surface, #fff)` |
| `--lc-swipe-deck-card-border-color` | `transparent` |
| `--lc-swipe-deck-card-border-width` | `0` |
| `--lc-swipe-deck-card-shadow` | `0 16px 40px rgba(0, 0, 0, 0.16)` |
| `--lc-swipe-deck-counter-color` | `var(--text-muted, #6b7280)` |
| `--lc-swipe-deck-depth` | `0` |
| `--lc-swipe-deck-gap` | `0.75rem` |
| `--lc-swipe-deck-height` | `100%` |
| `--lc-swipe-deck-p` | `0` |
| `--lc-swipe-deck-peek-offset` | `12px` |
| `--lc-swipe-deck-peek-scale` | `0.04` |
| `--lc-swipe-deck-save-color` | `var(--color-secondary, #f97316)` |
| `--lc-swipe-deck-skip-color` | `var(--text-muted, #6b7280)` |
| `--lc-swipe-deck-spring-duration` | `220ms` |
| `--lc-swipe-deck-throw-duration` | `320ms` |
| `--lc-swipe-deck-tint-save` | `rgba(249, 115, 22, 0.35)` |
| `--lc-swipe-deck-tint-skip` | `rgba(20, 26, 33, 0.35)` |

### lc-switch

Class: `lc-switch`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-switch-border-radius` | `var(--radius-full, 9999px)` |
| `--lc-switch-checked-track-background` | `var(--color-primary, #fabd2f)` |
| `--lc-switch-height` | `1.5rem` |
| `--lc-switch-padding` | `0.125rem` |
| `--lc-switch-thumb-background` | `#ffffff` |
| `--lc-switch-thumb-border-radius` | `var(--radius-full, 9999px)` |
| `--lc-switch-thumb-checked-background` | `var(--lc-switch-thumb-background, #ffffff)` |
| `--lc-switch-thumb-shadow` | `0 1px 2px rgba(0, 0, 0, 0.25)` |
| `--lc-switch-thumb-size` | `1.25rem` |
| `--lc-switch-track-background` | `var(--color-surface-lighter, #d5d0c4)` |
| `--lc-switch-width` | `2.5rem` |

### lc-table

Class: `lc-table`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-table-border-color` | `color-mix(in srgb, var(--text-color, #1a1a1a) 10%, transparent)` |
| `--lc-table-border-radius` | `var(--radius-box, var(--radius-md, 0.5rem))` |
| `--lc-table-border-width` | `1px` |
| `--lc-table-cell-color` | `var(--text-color, #4b5563)` |
| `--lc-table-cell-font-size` | `var(--text-sm, 0.875rem)` |
| `--lc-table-cell-padding` | `var(--_lc-table-pad-y) var(--_lc-table-pad-x)` |
| `--lc-table-cell-padding-x` | `var(--spacing-md, 0.75rem)` |
| `--lc-table-cell-padding-y` | `var(--spacing-sm, 0.5rem)` |
| `--lc-table-empty-color` | `var(--text-muted, #6b7280)` |
| `--lc-table-empty-padding` | `var(--spacing-2xl, 2rem)` |
| `--lc-table-header-background` | `var(--color-surface, #ffffff)` |
| `--lc-table-header-color` | `var(--text-muted, #6b7280)` |
| `--lc-table-header-font-size` | `var(--text-xs, 0.75rem)` |
| `--lc-table-header-font-weight` | `var(--font-semibold, 600)` |
| `--lc-table-header-text-transform` | `uppercase` |
| `--lc-table-link-color` | `var(--color-primary, #2563eb)` |
| `--lc-table-link-hover-color` | `var(--color-primary-dark, #1d4ed8)` |
| `--lc-table-link-max-width` | `22ch` |
| `--lc-table-row-background` | `var(--color-surface, #ffffff)` |
| `--lc-table-row-hover-background` | `var(--color-surface-light, #f3f4f6)` |
| `--lc-table-row-selected-background` | `var(--color-primary-surface, var(--color-surface-light, #eef2ff))` |
| `--lc-table-row-selected-edge` | `var(--color-primary, #4f46e5)` |
| `--lc-table-shadow` | `none` |
| `--lc-table-zebra-background` | `color-mix(in srgb, var(--text-color, #000) 3%, transparent)` |

### lc-tabs

Class: `lc-tabs`

Parts:

| Part | Description |
|---|---|
| `lc-tabs-item` | — |
| `lc-tabs-tab` | — |
| `lc-tabs-badge` | — |
| `lc-tabs-close` | — |
| `lc-tabs-tab-list` | — |
| `lc-tabs-panel` | — |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-tabs-active-background` | `transparent` |
| `--lc-tabs-active-border-color` | `var(--color-primary)` |
| `--lc-tabs-active-color` | `var(--text-color)` |
| `--lc-tabs-background` | `transparent` |
| `--lc-tabs-badge-background` | `var(--color-surface-lighter, var(--color-surface-dark))` |
| `--lc-tabs-badge-border-radius` | `999px` |
| `--lc-tabs-badge-color` | `var(--text-secondary)` |
| `--lc-tabs-badge-font-size` | `var(--text-xs, 0.7rem)` |
| `--lc-tabs-badge-font-weight` | `var(--font-medium, 500)` |
| `--lc-tabs-badge-padding` | `0.35rem` |
| `--lc-tabs-border-color` | `transparent` |
| `--lc-tabs-border-radius` | `0` |
| `--lc-tabs-border-width` | `0` |
| `--lc-tabs-close-border-radius` | `var(--radius-selector, 999px)` |
| `--lc-tabs-close-hover-background` | `var(--color-surface-lighter, rgba(0, 0, 0, 0.08))` |
| `--lc-tabs-close-inset` | `0.45rem` |
| `--lc-tabs-close-padding` | `0.1rem` |
| `--lc-tabs-close-space` | `1.65rem` |
| `--lc-tabs-color` | `var(--text-muted)` |
| `--lc-tabs-drag-over-color` | `var(--color-primary)` |
| `--lc-tabs-drag-over-width` | `2px` |
| `--lc-tabs-dragging-opacity` | `0.6` |
| `--lc-tabs-font-size` | `var(--text-sm, 0.875rem)` |
| `--lc-tabs-font-weight` | `var(--control-weight, var(--font-medium, 500))` |
| `--lc-tabs-gap` | `var(--spacing-xs, 0.25rem)` |
| `--lc-tabs-hover-background` | `var(--color-surface-dark)` |
| `--lc-tabs-hover-color` | `var(--color-primary-light)` |
| `--lc-tabs-item-border-radius` | `var(--radius-selector, var(--radius-sm, 0.375rem))` |
| `--lc-tabs-letter-spacing` | `var(--control-tracking, normal)` |
| `--lc-tabs-list-background` | `transparent` |
| `--lc-tabs-list-border-color` | `var(--color-surface-dark)` |
| `--lc-tabs-list-border-radius` | `var(--radius-field, var(--radius-md, 0.5rem))` |
| `--lc-tabs-padding` | `var(--spacing-md, 0.75rem) var(--spacing-lg, 1rem)` |
| `--lc-tabs-panel-padding` | `var(--spacing-lg, 1rem)` |
| `--lc-tabs-shadow` | `none` |
| `--lc-tabs-sticky-top` | `5rem` |
| `--lc-tabs-text-transform` | `var(--control-transform, none)` |

### lc-tag

Class: `lc-tag`

Parts:

| Part | Description |
|---|---|
| `lc-tag-container` | — |
| `lc-tag-label` | — |
| `lc-tag-count` | — |
| `lc-tag-close` | — |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-button-primary-color` | `#fff` |
| `--lc-tag-backdrop` | `none` |
| `--lc-tag-background` | `var(--color-surface-darker)` |
| `--lc-tag-border-color` | `transparent` |
| `--lc-tag-border-radius` | `var(--radius-selector, var(--radius-md))` |
| `--lc-tag-border-width` | `1px` |
| `--lc-tag-color` | `var(--text-color)` |
| `--lc-tag-count-font-weight` | `var(--font-medium, 500)` |
| `--lc-tag-count-opacity` | `0.65` |
| `--lc-tag-count-size` | `0.9em` |
| `--lc-tag-error-background` | `var(--color-danger)` |
| `--lc-tag-error-color` | `var(--color-inverse)` |
| `--lc-tag-font-size` | `var(--text-xs, 0.75rem)` |
| `--lc-tag-font-weight` | `var(--control-weight, var(--font-medium, 500))` |
| `--lc-tag-gap` | `0.375rem` |
| `--lc-tag-hover-filter` | `brightness(1.1)` |
| `--lc-tag-hover-shadow` | `var(--lc-tag-shadow, none)` |
| `--lc-tag-hover-transform` | `none` |
| `--lc-tag-info-background` | `var(--color-info)` |
| `--lc-tag-info-color` | `var(--color-inverse)` |
| `--lc-tag-padding-x` | `0.625rem` |
| `--lc-tag-padding-y` | `0.25rem` |
| `--lc-tag-primary-background` | `var(--color-primary)` |
| `--lc-tag-primary-color` | `var(--color-inverse)` |
| `--lc-tag-rounded-border-radius` | `9999px` |
| `--lc-tag-secondary-background` | `var(--color-secondary)` |
| `--lc-tag-secondary-color` | `var(--color-inverse)` |
| `--lc-tag-selected-background` | `var(--color-primary)` |
| `--lc-tag-selected-border-color` | `var(--color-primary)` |
| `--lc-tag-selected-color` | `var(--lc-button-primary-color, #fff)` |
| `--lc-tag-shadow` | `none` |
| `--lc-tag-success-background` | `var(--color-success)` |
| `--lc-tag-success-color` | `var(--color-inverse)` |
| `--lc-tag-warning-background` | `var(--color-warning)` |
| `--lc-tag-warning-color` | `var(--color-inverse)` |

### lc-testimonial-section

Class: `lc-testimonial-section`

### lc-text

Class: `lc-text`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-text-align` | `inherit` |
| `--lc-text-color` | `inherit` |
| `--lc-text-display` | `inline` |
| `--lc-text-eyebrow-color` | `var(--text-muted)` |
| `--lc-text-eyebrow-font-weight` | `var(--font-semibold, 600)` |
| `--lc-text-eyebrow-size` | `var(--text-xs, 0.75rem)` |
| `--lc-text-eyebrow-tracking` | `0.1em` |
| `--lc-text-font-family` | `inherit` |
| `--lc-text-font-weight` | `inherit` |
| `--lc-text-line-height` | `inherit` |
| `--lc-text-size` | `inherit` |
| `--lc-text-tracking` | `inherit` |
| `--lc-text-transform` | `none` |

### lc-textarea

Class: `lc-textarea`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-input-background` | `var(--color-surface-light, #ffffff)` |
| `--lc-input-border-color` | `var(--border-color, var(--color-surface, #e5e7eb))` |
| `--lc-input-border-radius` | `var(--radius-field, var(--radius-md, 0.375rem))` |
| `--lc-input-border-width` | `var(--border-width, 1px)` |
| `--lc-input-color` | `var(--text-color, inherit)` |
| `--lc-input-disabled-background` | `var(--color-surface-dark)` |
| `--lc-input-disabled-color` | `var(--text-muted)` |
| `--lc-input-disabled-opacity` | `0.6` |
| `--lc-input-focus-background` | `var(--lc-textarea-background, var(--lc-input-background))` |
| `--lc-input-focus-border-color` | `var(--color-primary)` |
| `--lc-input-focus-shadow` | `0 0 0 3px rgba(250, 189, 47, 0.1)` |
| `--lc-input-font-size` | `var(--text-sm, 0.9rem)` |
| `--lc-input-font-weight` | `var(--font-normal, 400)` |
| `--lc-input-hover-border-color` | `var(--color-primary-light)` |
| `--lc-input-label-color` | `var(--text-color, #1a1a1a)` |
| `--lc-input-label-font-size` | `var(--text-sm, 0.875rem)` |
| `--lc-input-label-font-weight` | `var(--font-semibold, 600)` |
| `--lc-input-label-letter-spacing` | `0` |
| `--lc-input-label-margin` | `0.5rem` |
| `--lc-input-label-text-transform` | `none` |
| `--lc-input-padding-x` | `0.75rem` |
| `--lc-input-padding-y` | `0.5rem` |
| `--lc-input-placeholder-color` | `var(--text-muted, #9ca3af)` |
| `--lc-input-readonly-background` | `var(--color-surface-dark)` |
| `--lc-input-required-color` | `var(--color-warning)` |
| `--lc-input-shadow` | `var(--shadow-field, var(--shadow-sm, 0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)))` |
| `--lc-input-transition` | `border-color 0.2s ease, background-color 0.2s ease, box-shadow 0.15s ease` |
| `--lc-textarea-background` | `var(--lc-input-background, var(--color-surface-light, #ffffff))` |
| `--lc-textarea-border-color` | `var(--lc-input-border-color, var(--border-color, var(--color-surface, #e5e7eb)))` |
| `--lc-textarea-border-radius` | `var(--lc-input-border-radius, var(--radius-field, var(--radius-md, 0.375rem)))` |
| `--lc-textarea-border-width` | `var(--lc-input-border-width, var(--border-width, 1px))` |
| `--lc-textarea-color` | `var(--lc-input-color, var(--text-color, inherit))` |
| `--lc-textarea-focus-background` | `var(--lc-input-focus-background, var(--lc-textarea-background, var(--lc-input-background)))` |
| `--lc-textarea-focus-shadow` | `var(--lc-input-focus-shadow, 0 0 0 3px rgba(250, 189, 47, 0.1))` |
| `--lc-textarea-line-height` | `var(--leading-normal, 1.5)` |
| `--lc-textarea-min-height` | `6rem` |
| `--lc-textarea-resize` | `vertical` |
| `--lc-textarea-shadow` | `var(--lc-input-shadow, var(--shadow-field, var(--shadow-sm, 0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1))))` |
| `--lc-textarea-width` | `100%` |

### lc-tile

Class: `lc-tile`

Parts:

| Part | Description |
|---|---|
| `lc-tile-shimmer` | — |
| `lc-tile-image` | — |
| `lc-tile-icon` | — |
| `lc-tile-media` | — |
| `lc-tile-badge` | — |
| `lc-tile-actions` | — |
| `lc-tile-close` | — |
| `lc-tile-footer` | — |
| `lc-tile-label` | — |
| `lc-tile-meta` | — |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-tile-aspect` | `1 / 1` |
| `--lc-tile-badge-background` | `rgba(8, 8, 7, 0.6)` |
| `--lc-tile-badge-color` | `#fff` |
| `--lc-tile-border-color` | `var(--border-color, var(--color-surface))` |
| `--lc-tile-border-radius` | `var(--radius-md, 0.5rem)` |
| `--lc-tile-border-width` | `1px` |
| `--lc-tile-close-background` | `rgba(8, 8, 7, 0.55)` |
| `--lc-tile-close-border-radius` | `var(--radius-selector, 999px)` |
| `--lc-tile-close-color` | `#fff` |
| `--lc-tile-close-hover-background` | `rgba(8, 8, 7, 0.8)` |
| `--lc-tile-close-padding` | `0.15rem` |
| `--lc-tile-color` | `var(--text-color, inherit)` |
| `--lc-tile-gap` | `0.5rem` |
| `--lc-tile-hover-border-color` | `var(--color-surface-lighter, var(--border-color))` |
| `--lc-tile-icon-color` | `var(--text-muted, currentColor)` |
| `--lc-tile-label-font-weight` | `var(--font-semibold, 600)` |
| `--lc-tile-label-size` | `var(--text-sm, 0.8rem)` |
| `--lc-tile-media-background` | `var(--color-surface)` |
| `--lc-tile-meta-color` | `var(--text-muted)` |
| `--lc-tile-meta-size` | `var(--text-xs, 0.7rem)` |
| `--lc-tile-selected-color` | `var(--color-primary)` |
| `--lc-tile-shimmer` | `rgba(255, 255, 255, 0.08)` |
| `--lc-tile-width` | `8rem` |

### lc-tile-grid

Class: `lc-tile-grid`

Parts:

| Part | Description |
|---|---|
| `lc-tile-grid-container` | The grid holding the tiles and the dock |

### lc-time

Class: none

### lc-timeline

Class: `lc-timeline`

Parts:

| Part | Description |
|---|---|
| `lc-timeline-entry` | — |
| `lc-timeline-marker` | — |
| `lc-timeline-main` | — |
| `lc-timeline-time` | — |
| `lc-timeline-title` | — |
| `lc-timeline-body` | — |
| `lc-timeline-extra` | — |
| `lc-timeline-day` | — |
| `lc-timeline-day-title` | — |
| `lc-timeline-list` | — |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-timeline-body-color` | `var(--text-secondary, #3f443f)` |
| `--lc-timeline-body-font-size` | `var(--text-sm, 0.875rem)` |
| `--lc-timeline-color` | `var(--text-color, inherit)` |
| `--lc-timeline-danger-background` | `var(--color-danger, #dc2626)` |
| `--lc-timeline-day-gap` | `1.5rem` |
| `--lc-timeline-day-title-color` | `var(--text-secondary, #3f443f)` |
| `--lc-timeline-day-title-font-size` | `var(--text-sm, 0.875rem)` |
| `--lc-timeline-day-title-font-weight` | `var(--font-semibold, 600)` |
| `--lc-timeline-day-title-margin-bottom` | `0.75rem` |
| `--lc-timeline-entry-gap` | `0.75rem` |
| `--lc-timeline-extra-gap` | `0.25rem` |
| `--lc-timeline-gap` | `1rem` |
| `--lc-timeline-info-background` | `var(--color-info, #1d4ed8)` |
| `--lc-timeline-line-color` | `var(--border-color, #e5e7eb)` |
| `--lc-timeline-line-width` | `2px` |
| `--lc-timeline-main-gap` | `0.125rem` |
| `--lc-timeline-marker-background` | `var(--color-surface, #ffffff)` |
| `--lc-timeline-marker-border-color` | `var(--border-color, #e5e7eb)` |
| `--lc-timeline-marker-border-radius` | `var(--radius-full, 9999px)` |
| `--lc-timeline-marker-border-width` | `2px` |
| `--lc-timeline-marker-offset` | `0.125rem` |
| `--lc-timeline-marker-size` | `1rem` |
| `--lc-timeline-primary-background` | `var(--color-primary, #101210)` |
| `--lc-timeline-secondary-background` | `var(--color-secondary, #e4572e)` |
| `--lc-timeline-success-background` | `var(--color-success, #15803d)` |
| `--lc-timeline-time-color` | `var(--text-muted, #6b7280)` |
| `--lc-timeline-time-font-size` | `var(--text-xs, 0.75rem)` |
| `--lc-timeline-title-color` | `var(--text-color, inherit)` |
| `--lc-timeline-title-font-size` | `var(--text-sm, 0.875rem)` |
| `--lc-timeline-title-font-weight` | `var(--font-semibold, 600)` |
| `--lc-timeline-warning-background` | `var(--color-warning, #d97706)` |

### lc-title-bar

Class: `lc-title-bar`

Parts:

| Part | Description |
|---|---|
| `lc-title-bar-titlebar` | The title bar container |
| `lc-title-bar-left` | The left section |
| `lc-title-bar-center` | The center section |
| `lc-title-bar-right` | The right section |
| `lc-title-bar-title` | The title text |
| `lc-title-bar-controls` | The window controls container |
| `lc-title-bar-minimize` | The minimize button |
| `lc-title-bar-maximize` | The maximize button |
| `lc-title-bar-close` | The close button |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-title-bar-background` | `transparent` |
| `--lc-title-bar-border` | `none` |
| `--lc-title-bar-control-gap` | `2px` |
| `--lc-title-bar-control-size` | `28px` |
| `--lc-title-bar-height` | `38px` |
| `--lc-title-bar-inset` | `78px` |

### lc-toast

Class: `lc-toast`

Parts:

| Part | Description |
|---|---|
| `lc-toast-icon` | — |
| `lc-toast-content` | — |
| `lc-toast-title` | — |
| `lc-toast-message` | — |
| `lc-toast-container` | — |
| `lc-toast-toast` | — |
| `lc-toast-body` | — |
| `lc-toast-tap` | — |
| `lc-toast-close` | — |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-toast-background` | `var(--color-surface)` |
| `--lc-toast-border-color` | `var(--color-primary)` |
| `--lc-toast-border-radius` | `var(--radius-box, var(--radius-lg, 0.5rem))` |
| `--lc-toast-bottom` | `0` |
| `--lc-toast-close-color` | `var(--text-muted)` |
| `--lc-toast-close-hover-background` | `var(--color-hover)` |
| `--lc-toast-close-hover-color` | `var(--color-primary)` |
| `--lc-toast-container-padding` | `1rem` |
| `--lc-toast-content-gap` | `0.75rem` |
| `--lc-toast-gap` | `0.75rem` |
| `--lc-toast-icon-color` | `var(--color-secondary)` |
| `--lc-toast-max-width` | `28rem` |
| `--lc-toast-message-color` | `var(--color-secondary)` |
| `--lc-toast-message-font-size` | `var(--text-sm, 0.875rem)` |
| `--lc-toast-min-width` | `20rem` |
| `--lc-toast-padding` | `1rem` |
| `--lc-toast-shadow` | `var(--shadow-box, var(--shadow-md, 0 4px 12px rgba(0, 0, 0, 0.15)))` |
| `--lc-toast-title-color` | `var(--color-primary)` |
| `--lc-toast-title-font-size` | `var(--text-sm, 0.875rem)` |
| `--lc-toast-title-font-weight` | `var(--font-semibold, 600)` |
| `--lc-toast-top` | `0` |

### lc-toc

Class: `lc-toc`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-toc-active-border-color` | `var(--color-primary)` |
| `--lc-toc-active-color` | `var(--text-color)` |
| `--lc-toc-border-color` | `var(--border-color)` |
| `--lc-toc-color` | `var(--text-muted)` |
| `--lc-toc-font-size` | `var(--text-caption, 0.8125rem)` |
| `--lc-toc-hover-color` | `var(--text-color)` |
| `--lc-toc-indent` | `0.75rem` |
| `--lc-toc-title-color` | `var(--text-muted)` |

### lc-toolbar

Class: `lc-toolbar`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-divider-margin` | — |
| `--lc-toolbar-background` | `var(--color-surface-dark)` |
| `--lc-toolbar-border-color` | `var(--border-color, var(--color-surface))` |
| `--lc-toolbar-border-radius` | `var(--radius-lg, 0.75rem)` |
| `--lc-toolbar-border-width` | `1px` |
| `--lc-toolbar-control-font-size` | `var(--text-sm, 0.8rem)` |
| `--lc-toolbar-control-height` | `2rem` |
| `--lc-toolbar-control-padding-x` | `0.6rem` |
| `--lc-toolbar-floating-background` | `var(--color-surface)` |
| `--lc-toolbar-gap` | `0.125rem` |
| `--lc-toolbar-height` | `2.5rem` |
| `--lc-toolbar-padding` | `0.25rem 0.5rem` |
| `--lc-toolbar-shadow` | `var(--shadow-lg, 0 8px 24px rgba(0, 0, 0, 0.25))` |
| `--lc-toolbar-vertical-padding` | `0.5rem 0.25rem` |

### lc-tooltip

Class: `lc-tooltip`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-tooltip-background` | `var(--color-surface-inverse, #1a1a1a)` |
| `--lc-tooltip-border-radius` | `var(--radius-box, var(--radius-sm, 0.25rem))` |
| `--lc-tooltip-color` | `var(--color-text-inverse, #fff)` |
| `--lc-tooltip-font-size` | `var(--text-xs, 0.75rem)` |
| `--lc-tooltip-font-weight` | `var(--font-medium, 500)` |
| `--lc-tooltip-line-height` | `1.4` |
| `--lc-tooltip-max-width` | `300px` |
| `--lc-tooltip-padding-x` | `0.625rem` |
| `--lc-tooltip-padding-y` | `0.375rem` |
| `--lc-tooltip-shadow` | `var(--shadow-md, 0 4px 6px rgba(0, 0, 0, 0.3))` |

### lc-tree

Class: `lc-tree`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-tree-background` | `var(--color-surface-darker)` |
| `--lc-tree-color` | `var(--text-color)` |

### lc-tree-item

Class: `lc-tree-item`

Parts:

| Part | Description |
|---|---|
| `lc-tree-item-item-content` | — |
| `lc-tree-item-children` | — |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-tree-item-active-background` | `color-mix(in srgb, var(--color-primary) 20%, transparent)` |
| `--lc-tree-item-active-color` | `var(--color-primary)` |
| `--lc-tree-item-border-radius` | `var(--radius-selector, 0.25rem)` |
| `--lc-tree-item-font-size` | `0.875rem` |
| `--lc-tree-item-gap` | `0.5rem` |
| `--lc-tree-item-hover-background` | `var(--color-surface-dark, rgba(255, 255, 255, 0.05))` |
| `--lc-tree-item-icon-color` | `inherit` |
| `--lc-tree-item-icon-size` | `16px` |
| `--lc-tree-item-indent` | `1rem` |
| `--lc-tree-item-marker-color` | `var(--color-primary)` |
| `--lc-tree-item-padding` | `0.25rem 0.5rem` |

### lc-week-hours

Class: `lc-week-hours`

Variables:

| Variable | Fallback |
|---|---|
| `--lc-week-hours-background` | `var(--color-surface, transparent)` |
| `--lc-week-hours-border-color` | `var(--border-color, rgba(0, 0, 0, 0.1))` |
| `--lc-week-hours-border-radius` | `var(--radius-box, var(--radius-lg, 0.75rem))` |
| `--lc-week-hours-border-width` | `1px` |
| `--lc-week-hours-color` | `var(--text-color, inherit)` |
| `--lc-week-hours-focus-color` | `var(--color-primary, currentColor)` |
| `--lc-week-hours-font-size` | `var(--text-sm, 0.875rem)` |
| `--lc-week-hours-label-color` | `var(--text-color, inherit)` |
| `--lc-week-hours-label-font-size` | `var(--text-sm, 0.875rem)` |
| `--lc-week-hours-label-font-weight` | `700` |
| `--lc-week-hours-label-gap` | `0.5rem` |
| `--lc-week-hours-muted-color` | `var(--text-muted, inherit)` |
| `--lc-week-hours-next-font-size` | `0.75rem` |
| `--lc-week-hours-padding-x` | `0.875rem` |
| `--lc-week-hours-padding-y` | `0.5rem` |
| `--lc-week-hours-row-gap` | `0.5rem` |
| `--lc-week-hours-row-height` | `3rem` |
| `--lc-week-hours-time-background` | `transparent` |
| `--lc-week-hours-time-border-color` | `var(--border-control, var(--border-color, rgba(0, 0, 0, 0.15)))` |
| `--lc-week-hours-time-border-radius` | `var(--radius-field, var(--radius-md, 0.5rem))` |
| `--lc-week-hours-time-max-width` | `10rem` |
| `--lc-week-hours-time-padding-x` | `0.375rem` |
| `--lc-week-hours-time-padding-y` | `0.3125rem` |
| `--lc-week-hours-times-basis` | `16rem` |
| `--lc-week-hours-times-gap` | `0.375rem` |

### lc-wizard

Class: `lc-wizard`

Parts:

| Part | Description |
|---|---|
| `lc-wizard-overlay` | Modal backdrop (when modal=true) |
| `lc-wizard-container` | Main wizard container |
| `lc-wizard-header` | Header with back button and step counter |
| `lc-wizard-btn-back` | Back/cancel button |
| `lc-wizard-step-counter` | Step X/Y indicator |
| `lc-wizard-progress` | Progress bar container |
| `lc-wizard-progress-fill` | Progress bar fill element |
| `lc-wizard-content` | Step content area |
| `lc-wizard-footer` | Footer with navigation button |
| `lc-wizard-btn-next` | Next/finish button |

Variables:

| Variable | Fallback |
|---|---|
| `--lc-wizard-border-color` | `var(--border-color, #404040)` |
| `--lc-wizard-border-radius` | `var(--radius-xl, 1.5rem)` |
| `--lc-wizard-border-width` | `3px` |
| `--lc-wizard-overlay-background` | `rgba(0, 0, 0, 0.6)` |
| `--lc-wizard-progress-fill` | `var(--color-primary, #fabd2f)` |
| `--lc-wizard-progress-height` | `0.375rem` |
| `--lc-wizard-shadow` | `none` |
