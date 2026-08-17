# Pannello del programma: finestra a tutto schermo con riquadri grandi,
# pensata per essere usata col dito sul touch screen del portatile.
#
# Scelte di fondo:
#
# - WPF e non WinForms: serve grafica decente (angoli arrotondati, ombre,
#   scalatura) e WinForms non la fa. WPF fa parte di Windows come WinForms,
#   quindi non c'e' niente da installare e non pesa piu' di un programma
#   qualsiasi. Un guscio tipo Electron porterebbe centinaia di MB per mostrare
#   quattro bottoni: escluso su un portatile con 8 GB.
#
# - Icone dal font "Segoe MDL2 Assets", presente in Windows 10: sono glifi
#   monocromatici e si rendono sempre. Le emoji a colori invece compaiono come
#   rettangoli vuoti, come si e' visto sulla versione precedente.
#
# - Il file e' scritto in ASCII puro (niente accenti, glifi indicati per codice):
#   PowerShell 5.1 legge i .ps1 come ANSI quando non trova il BOM UTF-8, e i
#   caratteri non ASCII rompono il parser.

param(
    # Costruisce la finestra e esce senza mostrarla: serve per verificare che
    # non ci siano errori nel codice grafico.
    [switch]$SoloVerifica
)

Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase

$cartella = Split-Path -Parent $MyInvocation.MyCommand.Path
$porta = 3000
$logServer = Join-Path $cartella 'server.log'
$logErrori = Join-Path $cartella 'server-errori.log'

# ---------------------------------------------------------------- il server ---

function Test-ServerAttivo {
    # Un tentativo di connessione a localhost risponde subito in entrambi i casi:
    # se la porta e' chiusa il rifiuto e' immediato, quindi la finestra non si
    # blocca e non serve nessun timeout.
    try {
        $c = New-Object System.Net.Sockets.TcpClient
        $c.Connect('127.0.0.1', $porta)
        $c.Close()
        return $true
    } catch {
        return $false
    }
}

function Start-Server {
    if (Test-ServerAttivo) { return }
    # Nascosto: il pannello e' l'interfaccia, una console nera in piu' sarebbe
    # solo ingombro per chi non se ne intende. L'output finisce nei log.
    Start-Process -FilePath 'node' -ArgumentList 'server.js' `
        -WorkingDirectory $cartella -WindowStyle Hidden `
        -RedirectStandardOutput $logServer -RedirectStandardError $logErrori
}

function Get-IndirizzoTelefono {
    # Si chiede al server invece di ricalcolarlo: la logica che scarta loopback e
    # indirizzi auto-assegnati sta in server.js, e duplicarla vorrebbe dire
    # doverla correggere in due posti.
    try {
        $dati = Invoke-RestMethod -Uri "http://localhost:$porta/api/indirizzi" -TimeoutSec 3
        if ($dati.locali.Count -eq 0) { return '' }
        return "http://$($dati.locali[0]):$($dati.porta)"
    } catch {
        return ''
    }
}

# ------------------------------------------------------------------- grafica ---

# I glifi sono indicati con le entita' numeriche di XAML per non mettere
# caratteri non ASCII nel file:
#   E722 fotocamera   EA18 scudo   E707 segnaposto   E8C7 carta
$xaml = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="Registrazione Ospiti B&amp;B"
        WindowState="Maximized" WindowStartupLocation="CenterScreen"
        Background="#F1F5F9" FontFamily="Segoe UI">
  <Window.Resources>

    <!-- Riquadro grande: bersaglio ampio per il dito, angoli arrotondati,
         ombra leggera. Il colore lo imposta ogni riquadro. -->
    <Style x:Key="Riquadro" TargetType="Button">
      <Setter Property="Foreground" Value="White"/>
      <Setter Property="Cursor" Value="Hand"/>
      <Setter Property="Margin" Value="14"/>
      <!-- Altezza fissa e centratura sul singolo riquadro. Lasciandoli riempire
           tutta la colonna diventavano rettangoli molto allungati, con l'icona
           sperduta in mezzo allo spazio vuoto; centrando invece la griglia i
           riquadri collassavano all'altezza del contenuto. -->
      <Setter Property="Height" Value="430"/>
      <Setter Property="VerticalAlignment" Value="Center"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="Button">
            <Border x:Name="sfondo" CornerRadius="18" Background="{TemplateBinding Background}">
              <Border.Effect>
                <DropShadowEffect Color="#334155" BlurRadius="14" ShadowDepth="3" Opacity="0.28"/>
              </Border.Effect>
              <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/>
            </Border>
            <ControlTemplate.Triggers>
              <!-- Riscontro visibile al tocco: senza, su touch screen non si
                   capisce se il tocco e' stato preso. -->
              <Trigger Property="IsPressed" Value="True">
                <Setter TargetName="sfondo" Property="Opacity" Value="0.75"/>
              </Trigger>
              <Trigger Property="IsMouseOver" Value="True">
                <Setter TargetName="sfondo" Property="Opacity" Value="0.92"/>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>

    <Style x:Key="Icona" TargetType="TextBlock">
      <Setter Property="FontFamily" Value="Segoe MDL2 Assets"/>
      <Setter Property="FontSize" Value="122"/>
      <Setter Property="HorizontalAlignment" Value="Center"/>
    </Style>

    <Style x:Key="Etichetta" TargetType="TextBlock">
      <Setter Property="FontSize" Value="32"/>
      <Setter Property="FontWeight" Value="SemiBold"/>
      <Setter Property="HorizontalAlignment" Value="Center"/>
      <Setter Property="Margin" Value="0,18,0,0"/>
    </Style>

  </Window.Resources>

  <Grid Margin="26,18,26,18">
    <Grid.RowDefinitions>
      <RowDefinition Height="Auto"/>
      <RowDefinition Height="*"/>
    </Grid.RowDefinitions>

    <!-- Intestazione: solo l'essenziale. Lo stato serve a capire se il telefono
         puo' collegarsi, l'indirizzo a digitarlo. -->
    <Grid Grid.Row="0" Margin="8,0,8,14">
      <Grid.ColumnDefinitions>
        <ColumnDefinition Width="*"/>
        <ColumnDefinition Width="Auto"/>
      </Grid.ColumnDefinitions>

      <TextBlock Text="Registrazione Ospiti" FontSize="28" FontWeight="Bold"
                 Foreground="#0F172A" VerticalAlignment="Center"/>

      <StackPanel Grid.Column="1" Orientation="Horizontal" VerticalAlignment="Center">
        <Ellipse x:Name="spia" Width="16" Height="16" Fill="#94A3B8" VerticalAlignment="Center"/>
        <TextBlock x:Name="stato" Text="avvio in corso" FontSize="19" Margin="10,0,0,0"
                   Foreground="#475569" VerticalAlignment="Center"/>
        <TextBlock x:Name="indirizzo" Text="" FontSize="19" Margin="22,0,0,0"
                   Foreground="#94A3B8" VerticalAlignment="Center"/>
      </StackPanel>
    </Grid>

    <!-- Tre riquadri in fila: colori e sagome diverse fra loro perche' si
         distinguano a colpo d'occhio. La registrazione ospiti non c'e' perche'
         si fa dal telefono; qui restano solo i portali, e stando in tre
         occupano piu' spazio ciascuno. -->
    <Grid Grid.Row="1">
      <Grid.ColumnDefinitions>
        <ColumnDefinition Width="*"/>
        <ColumnDefinition Width="*"/>
        <ColumnDefinition Width="*"/>
      </Grid.ColumnDefinitions>

      <!-- AutomationProperties.Name: il contenuto del riquadro e' icona piu'
           testo, quindi Windows non ricava da solo un'etichetta e il bottone
           risulterebbe senza nome per chi usa un lettore di schermo. -->
      <Button x:Name="btnAlloggiati" Style="{StaticResource Riquadro}" Background="#1E3A8A"
              AutomationProperties.Name="Alloggiati Web"
              Grid.Column="0">
        <StackPanel>
          <TextBlock Style="{StaticResource Icona}" Text="&#xEA18;"/>
          <TextBlock Style="{StaticResource Etichetta}" Text="Alloggiati Web"/>
        </StackPanel>
      </Button>

      <Button x:Name="btnApt" Style="{StaticResource Riquadro}" Background="#15803D"
              AutomationProperties.Name="APT Basilicata"
              Grid.Column="1">
        <StackPanel>
          <TextBlock Style="{StaticResource Icona}" Text="&#xE707;"/>
          <TextBlock Style="{StaticResource Etichetta}" Text="APT Basilicata"/>
        </StackPanel>
      </Button>

      <Button x:Name="btnFatture" Style="{StaticResource Riquadro}" Background="#B45309"
              AutomationProperties.Name="Fatture"
              Grid.Column="2">
        <StackPanel>
          <TextBlock Style="{StaticResource Icona}" Text="&#xE8C7;"/>
          <TextBlock Style="{StaticResource Etichetta}" Text="Fatture"/>
        </StackPanel>
      </Button>

    </Grid>
  </Grid>
</Window>
'@

$lettore = New-Object System.Xml.XmlNodeReader ([xml]$xaml)
$finestra = [Windows.Markup.XamlReader]::Load($lettore)

$spia      = $finestra.FindName('spia')
$stato     = $finestra.FindName('stato')
$indirizzo = $finestra.FindName('indirizzo')

# Icona della finestra e della barra delle applicazioni. Senza, comparirebbe
# quella di PowerShell, che non c'entra niente con il programma. Se per qualche
# motivo non si riesce a leggerla si va avanti: e' solo estetica.
try {
    Add-Type -AssemblyName System.Drawing
    $eseguibile = Join-Path $env:ProgramFiles ('nodejs' + [char]92 + 'node.exe')
    if (Test-Path $eseguibile) {
        $ico = [System.Drawing.Icon]::ExtractAssociatedIcon($eseguibile)
        $finestra.Icon = [System.Windows.Interop.Imaging]::CreateBitmapSourceFromHIcon(
            $ico.Handle,
            [System.Windows.Int32Rect]::Empty,
            [System.Windows.Media.Imaging.BitmapSizeOptions]::FromEmptyOptions())
    }
} catch { }

# ------------------------------------------------------------------- azioni ---

function Apri($url) {
    Start-Process $url
}

$finestra.FindName('btnAlloggiati').Add_Click({
    Apri 'https://alloggiatiweb.poliziadistato.it/portalealloggiati/Accesso.aspx?cc=IT'
})

$finestra.FindName('btnApt').Add_Click({
    Apri 'https://sist-aptbasilicata.turitweb.it/'
})

# Indirizzo base e non l'URL di autorizzazione: quello contiene state, nonce e
# code_challenge, parametri monouso legati a una singola sessione di login.
$finestra.FindName('btnFatture').Add_Click({
    Apri 'https://fatturazioneelettronica.aruba.it/'
})

# ---------------------------------------------------------- stato del server ---

function Aggiorna-Stato {
    if (Test-ServerAttivo) {
        $spia.Fill = 'Green'
        $stato.Text = 'pronto'
        $ind = Get-IndirizzoTelefono
        if ($ind) { $indirizzo.Text = "dal telefono:  $ind" } else { $indirizzo.Text = '' }
    } else {
        $spia.Fill = '#94A3B8'
        $stato.Text = 'avvio in corso'
        $indirizzo.Text = ''
    }
}

$timer = New-Object System.Windows.Threading.DispatcherTimer
$timer.Interval = [TimeSpan]::FromSeconds(4)
$timer.Add_Tick({ Aggiorna-Stato })

# Il server parte all'apertura del pannello. E' l'unico modo in cui viene
# avviato: la registrazione ospiti si fa dal telefono, quindi nessuno lo accende
# a mano. Per questo l'indirizzo mostrato in alto e' l'informazione piu' utile
# della finestra.
Start-Server
Aggiorna-Stato
$timer.Start()

if ($SoloVerifica) {
    Write-Output "finestra costruita senza errori: titolo '$($finestra.Title)'"
    $timer.Stop()
    exit 0
}

$finestra.ShowDialog() | Out-Null
$timer.Stop()
