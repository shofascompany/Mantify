; The two links that bring a login back to Mantify go away with the app (not when it is only updated).
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegKey HKCU "Software\Classes\com.mantify.app"
    DeleteRegKey HKCU "Software\Classes\mantify-playlists"
  ${endIf}
!macroend
