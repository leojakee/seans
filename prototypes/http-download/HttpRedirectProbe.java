package app.seans.cinema;
import com.sun.net.httpserver.*;
import javax.net.ssl.*;
import java.io.*;
import java.net.*;
import java.nio.file.*;
import java.security.KeyStore;
import java.util.*;

public class HttpRedirectProbe {
  static final String ETAG = "\"qa-v1\"";
  static final byte[] DATA = {1,2,3,4,5,6};
  static final Set<String> reached = Collections.synchronizedSet(new HashSet<>());
  static void require(boolean ok, String condition) { if (!ok) throw new AssertionError(condition); }
  static void go(HttpExchange x, int status, String location) throws IOException {
    if(location!=null)x.getResponseHeaders().set("Location",location);
    x.sendResponseHeaders(status,-1);
  }
  static File file;
  static void rejects(URI url, String message) throws Exception {
    try { HttpTransfer.transfer(url,file,null,100,cp->true); throw new AssertionError("accepted " + url); }
    catch(IOException e){ require(e.getMessage().contains(message),e.toString()); }
  }
  public static void main(String[] args) throws Exception {
    KeyStore keys=KeyStore.getInstance("PKCS12");
    try(InputStream in=Files.newInputStream(Path.of(args[0]))){keys.load(in,"testing123".toCharArray());}
    KeyManagerFactory km=KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
    km.init(keys,"testing123".toCharArray());
    TrustManagerFactory tm=TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
    tm.init(keys);
    SSLContext tls=SSLContext.getInstance("TLS");
    tls.init(km.getKeyManagers(),tm.getTrustManagers(),null);
    HttpsURLConnection.setDefaultSSLSocketFactory(tls.getSocketFactory());
    HttpsServer server=HttpsServer.create(new InetSocketAddress("127.0.0.1",0),0);
    server.setHttpsConfigurator(new HttpsConfigurator(tls));
    String base="https://127.0.0.1:"+server.getAddress().getPort();
    server.createContext("/",x->{
      try {
        String p=x.getRequestURI().getPath(), q=x.getRequestURI().getQuery();
        reached.add(p);
        if(p.equals("/start"))go(x,301,"./step");
        else if(p.equals("/step") && q==null)go(x,302,"?hop=2");
        else if(p.equals("/step"))go(x,303,base+"/step3");
        else if(p.equals("/step3"))go(x,307,"/step4");
        else if(p.equals("/step4"))go(x,308,"/file");
        else if(p.equals("/six"))go(x,301,"/start");
        else if(p.equals("/loop"))go(x,302,"/loop");
        else if(p.equals("/plain"))go(x,301,"http://127.0.0.1:1/plain");
        else if(p.equals("/credentials"))go(x,302,base.replace("://","://qa@")+"/file");
        else if(p.equals("/missing"))go(x,302,null);
        else if(p.equals("/malformed"))go(x,302,"https://[bad");
        else {
          boolean resumed="bytes=3-".equals(x.getRequestHeaders().getFirst("Range"));
          if(resumed) require(ETAG.equals(x.getRequestHeaders().getFirst("If-Range")),"If-Range forwarded");
          x.getResponseHeaders().set("ETag",p.equals("/changed")?"\"changed\"":ETAG);
          if(resumed)x.getResponseHeaders().set("Content-Range","bytes 3-5/6");
          x.sendResponseHeaders(resumed?206:200,resumed?3:6);
          x.getResponseBody().write(DATA,resumed?3:0,resumed?3:6);
        }
      } finally { x.close(); }
    });
    server.start();
    try {
      file=Files.createTempFile("seans-redirect-",".mp4").toFile();
      HttpTransfer.transfer(URI.create(base+"/start"),file,null,100,cp->true);
      require(Arrays.equals(Files.readAllBytes(file.toPath()),DATA),"five hops and bytes");
      require(reached.contains("/file"),"relative and query-only redirect target");
      Files.write(file.toPath(),new byte[]{1,2,3,99});
      HttpTransfer.transfer(URI.create(base+"/start"),file,new HttpTransfer.Checkpoint(3,ETAG,6),100,cp->true);
      require(Arrays.equals(Files.readAllBytes(file.toPath()),DATA),"resumed bytes through redirect chain");
      Files.write(file.toPath(),new byte[]{1,2,3});
      try {
        HttpTransfer.transfer(URI.create(base+"/changed"),file,new HttpTransfer.Checkpoint(3,ETAG,6),100,cp->true);
        throw new AssertionError("changed ETag accepted");
      } catch(HttpTransfer.RestartRequired expected){ require(file.length()==3,"partial untouched"); }
      rejects(URI.create(base+"/six"),"Слишком много");
      rejects(URI.create(base+"/loop"),"Слишком много");
      rejects(URI.create(base+"/plain"),"HTTPS");
      rejects(URI.create(base+"/credentials"),"HTTPS");
      rejects(URI.create(base+"/missing"),"не указал");
      rejects(URI.create(base+"/malformed"),"недопустимый адрес");
      System.out.println("PASS HTTPS redirects, relative and query-only Location, resume, ETag, hop cap, loop, downgrade, credentials, missing and malformed targets");
    } finally {
      server.stop(0);
      if(file!=null)Files.deleteIfExists(file.toPath());
    }
  }
}
