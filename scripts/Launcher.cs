using System;
using System.IO;
using System.Threading;
using System.Diagnostics;
using System.Windows.Forms;
using System.Reflection;
using System.IO.Compression;
[assembly:AssemblyTitle("Echoes of the Shogun")]
[assembly:AssemblyVersion("1.0.0.0")]
class Game {
 static string home = Environment.GetEnvironmentVariable("SHOGUN_DATA") ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Echoes of the Shogun");
 static string engine = Path.Combine(home,typeof(Game).Module.ModuleVersionId.ToString("N"));
 static string game = Path.Combine(engine,"resources","app");
 static string runtime = Path.Combine(engine,"Echoes of the Shogun.exe");
 static string data = Environment.GetEnvironmentVariable("SHOGUN_DATA") ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),"Echoes of the Shogun");
 static void Prepare(bool verify){
   using(var stream=Assembly.GetExecutingAssembly().GetManifestResourceStream("engine.zip"))
   using(var zip=new ZipArchive(stream,ZipArchiveMode.Read))
   using(var form=new Form()){
     form.Text="Preparing Echoes of the Shogun";
     form.Width=420;
     form.Height=90;
     form.StartPosition=FormStartPosition.CenterScreen;
     form.ControlBox=false;
     var bar=new ProgressBar{Dock=DockStyle.Fill,Maximum=zip.Entries.Count};
     form.Controls.Add(bar);
     int count=0;
     foreach(var entry in zip.Entries){
       var dest=Path.GetFullPath(Path.Combine(engine,entry.FullName));
       if(!dest.StartsWith(engine+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase))
         throw new InvalidDataException("Invalid game resource path");
       var file=new FileInfo(dest);
       if(!file.Exists || file.Length!=entry.Length){
         if(!verify && !form.Visible)form.Show();
         Directory.CreateDirectory(file.DirectoryName);
         var temp=dest+".partial";
         entry.ExtractToFile(temp,true);
         if(new FileInfo(temp).Length!=entry.Length)throw new InvalidDataException("Incomplete game file "+entry.FullName);
         if(file.Exists)File.Replace(temp,dest,null);
         else File.Move(temp,dest);
       }
       bar.Value=++count;
       if(count%10==0 && form.Visible)Application.DoEvents();
     }
   }
 }
 static Process Start(string file,string args,bool hidden,bool node=false){
   var info=new ProcessStartInfo(file,args){WorkingDirectory=game,UseShellExecute=false,CreateNoWindow=hidden,RedirectStandardOutput=node,RedirectStandardError=node};
   if(node)info.EnvironmentVariables["ELECTRON_RUN_AS_NODE"]="1";
   info.EnvironmentVariables["SHOGUN_DATA"]=data;
   info.EnvironmentVariables["SHOGUN_DESKTOP"]="1";
   info.EnvironmentVariables["SHOGUN_LAUNCH"]="1";
   return Process.Start(info);
 }
 static void Stop(Process p){try{if(p!=null&&!p.HasExited)p.Kill();}catch(InvalidOperationException){}}
 // Keep the normal origin when possible so saved progress remains available.
 static bool Available(int port,bool lan){
   var listener=new System.Net.Sockets.TcpListener(lan?System.Net.IPAddress.Any:System.Net.IPAddress.Loopback,port);
   try{listener.ExclusiveAddressUse=true;listener.Start();return true;}
   catch(System.Net.Sockets.SocketException){return false;}
   finally{listener.Stop();}
 }
 static int SelectPort(int preferred,bool lan=false){
   for(int port=preferred;port<preferred+200;port+=10){
     if(Available(port,lan))return port;
   }
   throw new IOException("No free local port near "+preferred);
 }
 [STAThread] static void Main(string[] args){
   bool verify=Array.IndexOf(args,"--check-service")>=0;
   bool unique;
   using(var mutex=new Mutex(true,"EchoesOfTheShogun_2",out unique)){
    if(!unique){Environment.ExitCode=2;return;}
    Process worker=null,relay=null;
    try{
      Directory.CreateDirectory(data);
      Prepare(verify);
      int pcPort=SelectPort(4283),phonePort=SelectPort(4282,true),posePort=SelectPort(4284);
      string local="http://127.0.0.1:"+pcPort+"/";
      Environment.SetEnvironmentVariable("SHOGUN_PC_PORT",pcPort.ToString());
      Environment.SetEnvironmentVariable("SHOGUN_PHONE_PORT",phonePort.ToString());
      Environment.SetEnvironmentVariable("SHOGUN_POSE_PORT",posePort.ToString());
      File.AppendAllText(Path.Combine(data,"relay.log"),"Game "+pcPort+" phones "+phonePort+" vision "+posePort+Environment.NewLine);
      var ready=new ManualResetEvent(false);
      bool serving=false;
      relay=Start(runtime,"phones.mjs",true,true);
      relay.ErrorDataReceived+=(sender,e)=>{
        if(e.Data!=null)try{File.AppendAllText(Path.Combine(data,"relay.log"),e.Data+Environment.NewLine);}catch(IOException){}
      };
      relay.BeginErrorReadLine();
      relay.OutputDataReceived+=(sender,e)=>{
        if(e.Data==null)ready.Set();
        else if(e.Data.StartsWith("Open ")){serving=true;ready.Set();}
      };
      relay.BeginOutputReadLine();
      bool online=ready.WaitOne(18000)&&serving&&!relay.HasExited;
      if(verify){
        if(!online)throw new Exception("Relay failed");
        using(var web=new System.Net.WebClient()){
          web.Proxy=null;
          string html=web.DownloadString(local);
          if(!html.Contains("<meta name=\"hand-relay\" content=\"enabled\">")||!html.Contains("<meta name=\"pose-worker\" content=\""+posePort+"\">"))throw new Exception("Game page unavailable");
        }
        return;
      }
      if(!online){
        Stop(relay);
        Environment.SetEnvironmentVariable("SHOGUN_OFFLINE","1");
        File.AppendAllText(Path.Combine(data,"relay.log"),"Starting offline game. Phone relay unavailable.\n");
      }
      try{worker=Start(Path.Combine(game,"python","python.exe"),"-B -u vision/openvino_worker.py --device INTEL_CPU --port "+posePort,true);}
      catch(Exception e){File.WriteAllText(Path.Combine(data,"vision.log"),e.Message);}
      var ui=Start(runtime,"--user-data-dir=\""+data+"\"",false);
      ui.WaitForExit();
      if(ui.ExitCode!=0){
         string edge=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),@"Microsoft\Edge\Application\msedge.exe");
         if(!File.Exists(edge))edge=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),@"Microsoft\Edge\Application\msedge.exe");
         string url=online?local:new Uri(Path.Combine(game,"dist","Shrine-Duel.html")).AbsoluteUri;
         File.AppendAllText(Path.Combine(data,"launch.log"),"Opening Edge fallback\n");var browser=Start(edge,"--start-fullscreen --app="+url+" --no-first-run --disable-background-mode --user-data-dir=\""+Path.Combine(data,"Edge")+"\"",false);
         browser.WaitForExit();
      }
    }catch(Exception e){
      Environment.ExitCode=1;
      if(verify)Console.Error.WriteLine(e);
      else MessageBox.Show(e.Message,"Echoes of the Shogun");
    }
    finally{Stop(worker);Stop(relay);}
   }
 }
}
